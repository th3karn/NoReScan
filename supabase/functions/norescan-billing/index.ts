import { createClient } from 'npm:@supabase/supabase-js@2';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { Buffer } from 'node:buffer';

function env(name: string) {
  const value = Deno.env.get(name);
  if (!value) throw Error('Configuration missing');
  return value;
}

const db = createClient(env('SUPABASE_URL'), env('SUPABASE_SERVICE_ROLE_KEY'), {
  auth: { persistSession: false, autoRefreshToken: false },
});

async function webhook(req: Request, provider: string) {
  const raw = await req.text();
  const paddle = provider === 'paddle';
  const razor = provider === 'razorpay';
  const header = req.headers.get(razor ? 'x-razorpay-signature' : provider + '-signature') ?? '';
  let signatures = [header];
  let message = raw;
  if (!razor) {
    const fields = header.split(paddle ? ';' : ',').map(x => x.trim().split('='));
    const ts = fields.find(([key]) => key === (paddle ? 'ts' : 't'))?.[1];
    if (!ts || !/^\d+$/.test(ts) || Math.abs(Date.now()/1000 - Number(ts)) > 300) throw Error();
    message = ts + (paddle ? ':' : '.') + raw;
    signatures = fields.filter(([key]) => key === (paddle ? 'h1' : 'v1')).map(([,v]) => v);
  }
  const expected = createHmac('sha256', env(provider.toUpperCase() + '_WEBHOOK_SECRET')).update(message).digest();
  if (!signatures.some(v => /^[a-f0-9]{64}$/i.test(v) && timingSafeEqual(expected, Buffer.from(v,'hex')))) throw Error();
  const event = JSON.parse(raw);
  const kind = event.event ?? event.event_type ?? event.type;
  if (!kind?.startsWith(provider === 'stripe' ? 'customer.subscription.' : 'subscription.')) return Response.json({ ignored: true });
  const sub = razor ? event.payload.subscription.entity : paddle ? event.data : event.data.object;
  const order = (sub.notes ?? sub.custom_data ?? sub.metadata)?.norescan_order;
  if (!order) return Response.json({ ignored: true });
  const eventId = razor ? createHmac('sha256',env('RAZORPAY_WEBHOOK_SECRET')).update(raw).digest('hex') : event.event_id ?? event.id;
  if (!sub.id || !eventId || !sub.status) throw Error();
  const {error} = await db.rpc('norescan_apply_event', {
    source: provider, event_key: eventId, order_key: order, sub_key: sub.id,
    customer_key: sub.customer_id ?? sub.customer ?? null, enabled: sub.status === 'active',
    at_time: new Date(paddle ? event.occurred_at : 1000 * (event.created_at ?? event.created)).toISOString(),
  });
  if (error) throw Error();
  return Response.json({ received: true });
}

Deno.serve(async req => {
  if (req.method !== 'POST') return new Response(null,{status:405});
  try {
    const hook = new URL(req.url).searchParams.get('webhook');
    const providers = ['razorpay','paddle','stripe'];
    if (hook && providers.includes(hook)) return await webhook(req, hook);
    const token = req.headers.get('authorization')?.replace(/^Bearer /i,'');
    if (!token) throw Error();
    const {data:{user}} = await db.auth.getUser(token);
    if (!user) throw Error();
    const {action,provider,plan,seats,subscriptionId} = await req.json();
    if (!providers.includes(provider)) throw Error();
    const razor = provider === 'razorpay';
    const paddle = provider === 'paddle';
    const key = env(provider.toUpperCase() + '_API_KEY');
    const auth = razor ? 'Basic ' + btoa(env('RAZORPAY_KEY_ID') + ':' + key) : 'Bearer ' + key;
    const base = razor ? 'https://api.razorpay.com/v1/' : paddle ?
      (Deno.env.get('PADDLE_LIVE') === 'true' ? 'https://api.paddle.com/' : 'https://sandbox-api.paddle.com/') :
      'https://api.stripe.com/v1/';
    async function post(path: string, params: Record<string, string | object | number>) {
      const response = await fetch(base + path, {method:'POST', redirect:'error',
        headers: { Authorization:auth, 'Content-Type': razor || paddle ? 'application/json' : 'application/x-www-form-urlencoded' },
        body: razor || paddle ? JSON.stringify(params) : new URLSearchParams(params as Record<string,string>)});
      if (!response.ok) throw Error();
      const result = await response.json();
      return paddle ? result.data : result;
    }
    if (action === 'cancel') {
      if (typeof subscriptionId !== 'string' || !/^sub_[a-z0-9_]+$/i.test(subscriptionId)) throw Error();
      const {data} = await db.from('norescan_orders').select('id').eq('owner',user.id)
        .eq('provider',provider).eq('subscription',subscriptionId).single();
      if (!data) throw Error();
      await post('subscriptions/' + subscriptionId + (razor || paddle ? '/cancel' : ''),
        razor ? {cancel_at_cycle_end:1} : paddle ? {effective_from:'next_billing_period'} : {cancel_at_period_end:'true'});
      return Response.json({success:true,status:'active',cancelAtPeriodEnd:true});
    }
    if (action !== 'checkout' || !['pro','team'].includes(plan) || !Number.isInteger(seats) ||
        seats < 1 || seats > 100 || (plan === 'pro' && seats !== 1)) throw Error();
    const price = env((provider + '_' + plan + '_PRICE_ID').toUpperCase());
    const {data: order} = await db.from('norescan_orders').insert({owner:user.id,provider,plan,seats}).select('id').single();
    if (!order) throw Error();
    const metadata = {norescan_order:order.id};
    const session = razor ? await post('subscriptions', {plan_id:price,quantity:seats,total_count:120,notes:metadata}) :
      paddle ? await post('transactions',{items:[{price_id:price,quantity:seats}],custom_data:metadata}) :
      await post('checkout/sessions',{mode:'subscription','line_items[0][price]':price,'line_items[0][quantity]':String(seats),
        'subscription_data[metadata][norescan_order]':order.id, success_url:env('CHECKOUT_SUCCESS_URL')});
    const url = session.short_url ?? session.checkout?.url ?? session.url;
    if (!session.id || !url || new URL(url).protocol !== 'https:') throw Error();
    return Response.json({provider,plan,id:session.id,url,currency:razor?'INR':'USD',
      amountMinor: seats * (razor ? (plan === 'team'?79900:49900) : (plan === 'team'?1500:800)),
      expiresAt: session.expires_at ? new Date(session.expires_at*1000).toISOString() : null});
  } catch {
    return Response.json({error:'Billing request rejected'},{status:400});
  }
});
