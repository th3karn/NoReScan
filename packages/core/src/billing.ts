import crypto from 'node:crypto';
import {
  BillingProviderName,
  PlanTier,
  PlanEntitlements,
  CheckoutSession,
  VerifiedWebhookEvent,
  SubscriptionStatus,
  defaultLogger,
} from '@coderecall/shared';
import { AuthManager, getEntitlementsForPlan } from './auth.js';

export interface CreateCheckoutInput {
  plan: PlanTier;
  email: string;
  seats?: number;
  successUrl?: string;
  cancelUrl?: string;
}

export interface BillingProvider {
  readonly name: BillingProviderName;
  createCheckoutSession(input: CreateCheckoutInput): Promise<CheckoutSession>;
  verifyWebhook(rawPayload: string | Buffer, signature: string, secret: string): Promise<VerifiedWebhookEvent>;
  cancelSubscription(subscriptionId: string): Promise<{ success: boolean; status: SubscriptionStatus }>;
}

function matches(expected: string, supplied: string) {
  return /^[a-f0-9]{64}$/i.test(supplied) &&
    crypto.timingSafeEqual(Buffer.from(expected, 'hex'), Buffer.from(supplied, 'hex'));
}

abstract class RemoteProvider implements BillingProvider {
  abstract readonly name: BillingProviderName;
  constructor(private auth = new AuthManager()) {}

  private async request(action: string, params: object) {
    const account = this.auth.credentialsStore.getActiveAccount();
    if (!account) throw new Error('Login required');
    return this.auth.cloudClient.request('/functions/v1/norescan-billing', account.token,
      { action, provider: this.name, ...params });
  }

  async createCheckoutSession({ plan, seats = 1 }: CreateCheckoutInput): Promise<CheckoutSession> {
    if (!['pro','team'].includes(plan) || !Number.isSafeInteger(seats) || seats < 1) throw new Error('Invalid plan or seats');
    const session = await this.request('checkout', { plan, seats });
    if (session.provider !== this.name || session.plan !== plan || !session.id ||
        new URL(session.url).protocol !== 'https:') throw new Error('Invalid checkout response');
    return session;
  }

  async cancelSubscription(subscriptionId: string) {
    return this.request('cancel', { subscriptionId });
  }

  async verifyWebhook(raw: string | Buffer, signature: string, secret: string): Promise<VerifiedWebhookEvent> {
    if (!secret || !signature) throw new Error('Missing webhook credentials');
    const provider = this.name;
    const body = raw.toString();
    let signed = body;
    let signatures = [signature];
    if (provider !== 'razorpay') {
      const paddle = provider === 'paddle';
      const fields = signature.split(paddle ? ';' : ',').map(part => part.trim().split('='));
      const timestamp = fields.find(([k]) => k === (paddle ? 'ts' : 't'))?.[1];
      if (!timestamp || !/^\d+$/.test(timestamp) || Math.abs(Date.now()/1000 - Number(timestamp)) > 300)
        throw new Error('Invalid webhook timestamp');
      signed = timestamp + (paddle ? ':' : '.') + body;
      signatures = fields.filter(([k]) => k === (paddle ? 'h1' : 'v1')).map(([,v]) => v);
    }
    const expected = crypto.createHmac('sha256', secret).update(signed).digest('hex');
    if (!signatures.some(s => matches(expected, s))) throw new Error('Invalid webhook signature');
    const payload = JSON.parse(body);
    const eventType = payload.event_type ?? payload.event ?? payload.type;
    if (!eventType) throw new Error('Missing event type');
    return {
      provider, eventType, payload,
      id: payload.event_id ?? payload.id ?? crypto.createHash('sha256').update(body).digest('hex'),
      subscriptionId: payload.payload?.subscription?.entity?.id ?? payload.data?.object?.subscription ??
        payload.data?.object?.id ?? payload.data?.id,
    };
  }
}

export class RazorpayProvider extends RemoteProvider { readonly name = 'razorpay'; }
export class PaddleProvider extends RemoteProvider { readonly name = 'paddle'; }
export class StripeProvider extends RemoteProvider { readonly name = 'stripe'; }

/**
 * Central Billing Engine coordinating subscriptions, checkouts, and signed entitlements.
 */
export class BillingEngine {
  private providers: Map<BillingProviderName, BillingProvider> = new Map();
  private processedEvents = new Set<string>();

  constructor() {
    this.providers.set('razorpay', new RazorpayProvider());
    this.providers.set('paddle', new PaddleProvider());
    this.providers.set('stripe', new StripeProvider());
  }

  public getProvider(name: BillingProviderName = 'razorpay'): BillingProvider {
    const p = this.providers.get(name);
    if (!p) throw new Error(`Unsupported billing provider: ${name}`);
    return p;
  }

  public async createCheckout(input: CreateCheckoutInput, providerName: BillingProviderName = 'razorpay'): Promise<CheckoutSession> {
    const provider = this.getProvider(providerName);
    return provider.createCheckoutSession(input);
  }

  /**
   * Idempotent webhook handler: ensures each webhook event is processed exactly once.
   */
  public async handleWebhook(
    providerName: BillingProviderName,
    rawPayload: string | Buffer,
    signature: string,
    secret: string
  ): Promise<{ processed: boolean; event: VerifiedWebhookEvent }> {
    const provider = this.getProvider(providerName);
    const event = await provider.verifyWebhook(rawPayload, signature, secret);

    if (this.processedEvents.has(providerName + event.id)) {
      defaultLogger.warn(`Webhook event ${event.id} already processed. Idempotent skip.`);
      return { processed: false, event };
    }

    this.processedEvents.add(providerName + event.id);
    defaultLogger.info(`Processed ${providerName} webhook ${event.eventType} for sub ${event.subscriptionId}`);
    return { processed: true, event };
  }

  /**
   * Generates a tamper-proof HMAC-SHA256 signed entitlement token.
   */
  public createSignedEntitlement(plan: PlanTier, signingSecret: string): PlanEntitlements {
    if (!signingSecret) throw new Error("Missing signing secret");
    const base = getEntitlementsForPlan(plan);
    const expiresAt = new Date(Date.now() + 30 * 24 * 3600 * 1000).toISOString();
    const payloadToSign = `${plan}:${JSON.stringify(base.features)}:${JSON.stringify(base.limits)}:${expiresAt}`;
    const signature = crypto.createHmac('sha256', signingSecret).update(payloadToSign).digest('hex');

    return {
      ...base,
      expiresAt,
      signature,
    };
  }

  /**
   * Verifies the cryptographic integrity of a signed entitlement object.
   */
  public verifySignedEntitlement(entitlement: PlanEntitlements, signingSecret: string): boolean {
    if (!entitlement.signature || !entitlement.expiresAt) return false;
    if (!signingSecret || !(Date.parse(entitlement.expiresAt) > Date.now())) return false;

    const payloadToSign = `${entitlement.plan}:${JSON.stringify(entitlement.features)}:${JSON.stringify(entitlement.limits)}:${entitlement.expiresAt}`;
    const expected = crypto.createHmac('sha256', signingSecret).update(payloadToSign).digest('hex');

    return matches(expected, entitlement.signature);
  }
}
