import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import {
  PlanTier,
  PlanEntitlements,
  UserAccount,
  UserCredentialsFile,
  DeviceRegistration,
} from '@coderecall/shared';
import { defaultLogger, getEnv } from '@coderecall/shared';

export const COMMUNITY_ENTITLEMENTS: PlanEntitlements = {
  plan: 'community',
  features: {
    cloudSync: false,
    cloudBackup: false,
    teamMemory: false,
    teamAnalytics: false,
    auditLogs: false,
    sso: false,
    selfHosted: true,
  },
  limits: {
    devices: 1,
    cloudStorageGb: 0,
    syncedProjects: 0,
  },
};

export const PRO_ENTITLEMENTS: PlanEntitlements = {
  plan: 'pro',
  features: {
    cloudSync: true,
    cloudBackup: true,
    teamMemory: false,
    teamAnalytics: false,
    auditLogs: false,
    sso: false,
    selfHosted: true,
  },
  limits: {
    devices: 3,
    cloudStorageGb: 5,
    syncedProjects: 10,
  },
};

export const TEAM_ENTITLEMENTS: PlanEntitlements = {
  plan: 'team',
  features: {
    cloudSync: true,
    cloudBackup: true,
    teamMemory: true,
    teamAnalytics: true,
    auditLogs: true,
    sso: false,
    selfHosted: true,
  },
  limits: {
    devices: 5,
    cloudStorageGb: 20,
    syncedProjects: 50,
    seats: 5,
  },
};

export const ENTERPRISE_ENTITLEMENTS: PlanEntitlements = {
  plan: 'enterprise',
  features: {
    cloudSync: true,
    cloudBackup: true,
    teamMemory: true,
    teamAnalytics: true,
    auditLogs: true,
    sso: true,
    selfHosted: true,
  },
  limits: {
    devices: 999,
    cloudStorageGb: 500,
    syncedProjects: 999,
    seats: 999,
  },
};

export function getEntitlementsForPlan(plan: PlanTier): PlanEntitlements {
  switch (plan) {
    case 'pro':
      return PRO_ENTITLEMENTS;
    case 'team':
      return TEAM_ENTITLEMENTS;
    case 'enterprise':
      return ENTERPRISE_ENTITLEMENTS;
    default:
      return COMMUNITY_ENTITLEMENTS;
  }
}

/**
 * Manages the user credentials stored at ~/.norescan/credentials.json
 */
export class CredentialsStore {
  private customDir?: string;

  constructor(customDir?: string) {
    this.customDir = customDir;
  }

  public getFilePath(): string {
    if (this.customDir) {
      return path.join(this.customDir, 'cloud-v2.json');
    }
    const homeOverride = getEnv('CODERECALL_HOME', 'NORESCAN_HOME');
    if (homeOverride) {
      return path.join(homeOverride, 'cloud-v2.json');
    }
    const newPath = path.join(os.homedir(), '.coderecall', 'cloud-v2.json');
    const legacyPath = path.join(os.homedir(), '.norescan', 'cloud-v2.json');
    if (!fs.existsSync(newPath) && fs.existsSync(legacyPath)) {
      return legacyPath;
    }
    return newPath;
  }

  public load(): UserCredentialsFile {
    const filePath = this.getFilePath();
    try {
      if (!fs.existsSync(filePath)) {
        return { version: 1, accounts: {} };
      }
      const raw = fs.readFileSync(filePath, 'utf8');
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed.accounts === 'object') {
        return parsed as UserCredentialsFile;
      }
      return { version: 1, accounts: {} };
    } catch (err: any) {
      defaultLogger.warn(`Failed to read credentials file at ${filePath}: ${err.message}`);
      return { version: 1, accounts: {} };
    }
  }

  public save(creds: UserCredentialsFile): void {
    const filePath = this.getFilePath();
    const dir = path.dirname(filePath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    }
    fs.writeFileSync(filePath, JSON.stringify(creds, null, 2), {
      encoding: 'utf8',
      mode: 0o600,
    });
  }

  public getActiveAccount(): UserAccount | null {
    const creds = this.load();
    if (!creds.activeAccount || !creds.accounts[creds.activeAccount]) {
      // If no activeAccount is explicitly set, take the first available
      const keys = Object.keys(creds.accounts);
      if (keys.length > 0) {
        return creds.accounts[keys[0]];
      }
      return null;
    }
    return creds.accounts[creds.activeAccount];
  }

  public setActiveAccount(emailOrId: string): boolean {
    const creds = this.load();
    const foundKey = Object.keys(creds.accounts).find(
      (k) => k === emailOrId || creds.accounts[k].email === emailOrId || creds.accounts[k].userId === emailOrId
    );
    if (!foundKey) return false;
    creds.activeAccount = foundKey;
    this.save(creds);
    return true;
  }

  public addOrUpdateAccount(account: UserAccount): void {
    const creds = this.load();
    const key = account.email || account.userId;
    creds.accounts[key] = account;
    creds.activeAccount = key;
    this.save(creds);
  }

  public removeAccount(emailOrId?: string): boolean {
    const creds = this.load();
    if (!emailOrId) {
      if (creds.activeAccount) {
        delete creds.accounts[creds.activeAccount];
        creds.activeAccount = Object.keys(creds.accounts)[0];
        this.save(creds);
        return true;
      }
      return false;
    }

    const foundKey = Object.keys(creds.accounts).find(
      (k) => k === emailOrId || creds.accounts[k].email === emailOrId || creds.accounts[k].userId === emailOrId
    );
    if (!foundKey) return false;
    delete creds.accounts[foundKey];
    if (creds.activeAccount === foundKey) {
      creds.activeAccount = Object.keys(creds.accounts)[0];
    }
    this.save(creds);
    return true;
  }

  public clear(): void {
    const creds: UserCredentialsFile = { version: 1, accounts: {} };
    this.save(creds);
  }
}

/**
 * Cloud API Client interface for Authentication & Device Registration.
 */
export class CloudClient {
  constructor(private endpoint = getEnv('CODERECALL_SUPABASE_URL', 'NORESCAN_SUPABASE_URL')) {}

  async request(route: string, token: string, body?: object) {
    const key = getEnv('CODERECALL_SUPABASE_PUBLISHABLE_KEY', 'NORESCAN_SUPABASE_PUBLISHABLE_KEY');
    if (!this.endpoint || !key || !token.trim()) throw new Error('Cloud authentication is not configured');
    const url = new URL(this.endpoint);
    if (url.protocol !== 'https:' || url.username || url.password) throw new Error('Invalid cloud endpoint');
    const response = await fetch(new URL(route, url.origin), {
      method: body ? 'POST' : 'GET', redirect: 'error', signal: AbortSignal.timeout(15000),
      headers: { apikey: key, Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (!response.ok) throw new Error('Cloud request rejected (' + response.status + ')');
    return response.json() as Promise<any>;
  }

  async validateToken(token: string, deviceId: string, deviceName: string) {
    const identity = await this.request('/auth/v1/user', token);
    if (!identity.id || !identity.email) throw new Error('Invalid account');
    const plan: PlanTier = await this.request('/rest/v1/rpc/norescan_register', token,
      { device: deviceId, label: deviceName, platform_name: os.platform() });
    if (!['community','pro','team','enterprise'].includes(plan)) throw new Error('Invalid plan');
    const entitlements = getEntitlementsForPlan(plan);
    const user: UserAccount = { userId: identity.id, email: identity.email, token,
      lastLoginAt: new Date().toISOString(), deviceId, deviceName, plan, entitlements };
    return { user, entitlements };
  }

  async listDevices(token: string, currentDeviceId: string, currentDeviceName: string): Promise<DeviceRegistration[]> {
    return this.request('/rest/v1/norescan_devices?select=deviceId:id,name,platform,lastSeenAt:last_seen&revoked=is.false', token);
  }
}

function publicAccount({ userId, email, name, plan }: UserAccount) {
  return { userId, email, name, plan, entitlements: getEntitlementsForPlan(plan) };
}

/**
 * Central AuthManager for NoReScan.
 * Coordinates device identity, token management, and entitlements.
 */
export class AuthManager {
  public readonly credentialsStore: CredentialsStore;
  public readonly cloudClient: CloudClient;
  public readonly deviceId: string;
  public readonly deviceName: string;

  constructor(options?: { customCredentialsDir?: string; cloudEndpoint?: string }) {
    this.credentialsStore = new CredentialsStore(options?.customCredentialsDir);
    this.cloudClient = new CloudClient(options?.cloudEndpoint);
    this.deviceId = this.resolveDeviceId();
    this.deviceName = this.resolveDeviceName();
  }

  private resolveDeviceId(): string {
    const host = os.hostname();
    const user = os.userInfo().username || 'dev';
    return crypto.createHash('sha256').update(`${host}:${user}`).digest('hex').slice(0, 16);
  }

  private resolveDeviceName(): string {
    const host = os.hostname();
    const platform = os.platform();
    return `${host} (${platform})`;
  }

  /**
   * Logs in using an API token or JWT.
   */
  public async loginWithToken(token: string) {
    const { user, entitlements } = await this.cloudClient.validateToken(token, this.deviceId, this.deviceName);
    user.entitlements = entitlements;
    this.credentialsStore.addOrUpdateAccount(user);
    defaultLogger.info(`Successfully authenticated as ${user.email} [Plan: ${user.plan}]`);
    return publicAccount(user);
  }

  /**
   * Logs out the active account or specified account.
   */
  public logout(emailOrId?: string): boolean {
    return this.credentialsStore.removeAccount(emailOrId);
  }

  /**
   * Returns current login state, active account, and plan entitlements.
   */
  public whoami(): {
    loggedIn: boolean;
    account: ReturnType<typeof publicAccount> | null;
    entitlements: PlanEntitlements;
    deviceId: string;
    deviceName: string;
  } {
    const account = this.credentialsStore.getActiveAccount();
    if (!account) {
      return {
        loggedIn: false,
        account: null,
        entitlements: COMMUNITY_ENTITLEMENTS,
        deviceId: this.deviceId,
        deviceName: this.deviceName,
      };
    }

    const entitlements = getEntitlementsForPlan(account.plan);
    return {
      loggedIn: true,
      account: publicAccount(account),
      entitlements,
      deviceId: this.deviceId,
      deviceName: this.deviceName,
    };
  }

  /**
   * Returns the active entitlements for the current machine.
   * If logged out, returns the Community (Free) entitlements.
   */
  public getEntitlements(): PlanEntitlements {
    return this.whoami().entitlements;
  }

  /**
   * Lists devices registered under the active account.
   */
  async verifiedStatus() {
    const account = this.credentialsStore.getActiveAccount();
    if (account) {
      const verified = await this.cloudClient.validateToken(account.token, this.deviceId, this.deviceName);
      this.credentialsStore.addOrUpdateAccount(verified.user);
    }
    return this.whoami();
  }

  public async revokeDevice(id: string) {
    const account = this.credentialsStore.getActiveAccount();
    if (!account) throw new Error('Login required');
    if (!await this.cloudClient.request('/rest/v1/rpc/norescan_revoke', account.token, { device: id })) throw new Error('Unknown device');
    if (id === this.deviceId) this.logout();
  }

  public async listDevices(): Promise<DeviceRegistration[]> {
    const account = this.credentialsStore.getActiveAccount();
    if (!account) {
      return [
        {
          deviceId: this.deviceId,
          name: `${this.deviceName} (Local-only, not logged in)`,
          platform: os.platform(),
          lastSeenAt: new Date().toISOString(),
        },
      ];
    }
    return this.cloudClient.listDevices(account.token, this.deviceId, this.deviceName);
  }
}

