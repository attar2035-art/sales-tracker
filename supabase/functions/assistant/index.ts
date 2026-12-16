// Management AI assistant: answers Arabic report questions over live sales data.
// Security model: this function NEVER runs free SQL. It only calls a fixed set of
// read-only report_* RPCs (see migration 20261207120000). Access is limited to
// users whose role is admin or manager. The Anthropic API key lives only here as
// the ANTHROPIC_API_KEY secret.
import { serve } from 'https://deno.land/std@0.224.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.39.0';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });

const MODEL = 'claude-opus-5-5';
const ANTHROPIC_URL = 'https://api.anthropic.com/v1/messages';
const MAX_TOOL_ROUNDS = 6;

// Fixed tool catalog -> report_* RPCs. Keep names/args in sync with the migration.
const TOOLS = [
  {
    name: 'get_daily_entries',
    description: 'متابعة الإدخال اليومي للمناديب: مين عمل الإدخال في يوم معيّن ومين ناقص، وتغطية آخر ٧ أيام. المندوب بأكتر من منطقة يُحسب مرة. لو مابعتش تاريخ بيرجّع إدخالات أمس.',
    input_schema: {
      type: 'object',
      properties: { date: { type: 'string', description: 'تاريخ بصيغة YYYY-MM-DD (اختياري، الافتراضي أمس بتوقيت الرياض)' } },
    },
  },
  {
    name: 'get_targets',
    description: 'الأهداف الشهرية مقابل المحقق (مبيعات/تحصيل) لكل مندوب/منطقة + الإجماليات ونِسَب التحقيق. لو مابعتش سنة/شهر بيرجّع الشهر الحالي.',
    input_schema: {
      type: 'object',
      properties: { year: { type: 'integer' }, month: { type: 'integer', description: '1-12' } },
    },
  },
  {
    name: 'get_sales_day',
    description: 'مبيعات (وتحصيل ومرتجعات) يوم واحد مع تفصيل لكل مندوب/منطقة والإجمالي. لو مابعتش تاريخ بيرجّع مبيعات أمس بتوقيت الرياض.',
    input_schema: {
      type: 'object',
      properties: { date: { type: 'string', description: 'تاريخ بصيغة YYYY-MM-DD (اختياري، الافتراضي أمس)' } },
    },
  },
  {
    name: 'get_sales_week',
    description: 'مبيعات (وتحصيل) آخر أسبوع يوم بيوم: صف لكل يوم بالتاريخ واليوم والإجمالي وعدد المناديب، مع إجمالي الأسبوع. الافتراضي آخر ٧ أيام منتهية بأمس.',
    input_schema: {
      type: 'object',
      properties: { days: { type: 'integer', description: 'عدد الأيام (اختياري، الافتراضي 7)' } },
    },
  },
  {
    name: 'get_region_debts',
    description: 'مديونيات كل المناطق: الإجمالي وأعمار الديون (١-٤٥/٦٠/٩٠/١٢٠/١٥٠+) والمتأخر فوق ٩٠ يوم وعدد العملاء المدينين، مع الإجمالي العام.',
    input_schema: { type: 'object', properties: {} },
  },
  {
    name: 'get_customer_debts',
    description: 'قائمة عملاء منطقة معيّنة بمديونياتهم وأعمار ديونهم، مع فلتر حد أدنى للمبلغ وفلتر أعمار اختياري.',
    input_schema: {
      type: 'object',
      properties: {
        region: { type: 'string', description: 'اسم المنطقة بالضبط كما في النظام' },
        min_amount: { type: 'number', description: 'حد أدنى للمديونية (مثلاً 500)' },
        aging: { type: 'string', enum: ['over90', 'over120', 'over150'], description: 'فلتر أعمار اختياري' },
      },
      required: ['region'],
    },
  },
  {
    name: 'get_pareto',
    description: 'تحليل باريتو لمنطقة: «الحيتان» (العملاء اللي يمثّلون ٨٠٪ من الدين) فوق حد أدنى (الافتراضي ٥٠٠).',
    input_schema: {
      type: 'object',
      properties: {
        region: { type: 'string', description: 'اسم المنطقة بالضبط كما في النظام' },
        min_amount: { type: 'number', description: 'حد أدنى للمديونية (الافتراضي 500)' },
      },
      required: ['region'],
    },
  },
];

const RPC_FOR: Record<string, (a: any) => [string, Record<string, unknown>]> = {
  get_daily_entries: (a) => ['report_daily_entries', { p_date: a.date ?? null }],
  get_targets: (a) => ['report_targets', { p_year: a.year ?? null, p_month: a.month ?? null }],
  get_sales_day: (a) => ['report_sales_day', { p_date: a.date ?? null }],
  get_sales_week: (a) => ['report_sales_week', { p_days: a.days ?? 7 }],
  get_region_debts: () => ['report_region_debts', {}],
  get_customer_debts: (a) => ['report_customer_debts', { p_region: a.region, p_min: a.min_amount ?? 0, p_aging: a.aging ?? null }],
  get_pareto: (a) => ['report_pareto', { p_region: a.region, p_min: a.min_amount ?? 500 }],
};

serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405);

  const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
  const ANON = Deno.env.get('SUPABASE_ANON_KEY')!;
  const SERVICE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
  const APIKEY = Deno.env.get('ANTHROPIC_API_KEY');
  if (!APIKEY) return json({ error: 'المساعد غير مُفعّل بعد: مفتاح ANTHROPIC_API_KEY غير مضبوط في أسرار الدالة.' }, 503);

  // --- Authenticate + authorize (admin/manager only) ---
  const authz = req.headers.get('Authorization') || '';
  if (!authz.startsWith('Bearer ')) return json({ error: 'غير مصرّح' }, 401);
  const token = authz.slice('Bearer '.length).trim();
  const authed = createClient(SUPABASE_URL, ANON, { global: { headers: { Authorization: authz } } });
  // Pass the JWT explicitly: on the server there is no persisted session, so a
  // bare getUser() would not see the request token and would 401 valid users.
  const { data: { user } } = await authed.auth.getUser(token);
  if (!user) return json({ error: 'الجلسة منتهية، سجّل الدخول من جديد.' }, 401);
  const svc = createClient(SUPABASE_URL, SERVICE);
  const { data: roleRow } = await svc.from('user_roles').select('role').eq('user_id', user.id).single();
  const role = roleRow?.role;
  if (role !== 'admin' && role !== 'manager') return json({ error: 'هذه الأداة متاحة للإدارة فقط.' }, 403);

  // --- Parse incoming conversation ---
  let body: any;
  try { body = await req.json(); } catch { return json({ error: 'جسم الطلب غير صالح' }, 400); }
  const incoming: Array<{ role: string; content: string }> = Array.isArray(body?.messages) ? body.messages : [];
  const clean = incoming
    .filter((m) => (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string' && m.content.trim())
    .slice(-12);
  if (!clean.length) return json({ error: 'لا توجد رسالة' }, 400);

  // Region names (exact) to help the model pass correct region args.
  let regionList = '';
  try {
    const { data } = await svc.from('_assistant_active_reps').select('region');
    const names = [...new Set((data || []).map((r: any) => r.region))];
    if (names.length) regionList = `\nالمناطق المتاحة بالضبط: ${names.join(' / ')}.`;
  } catch { /* non-fatal */ }

  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Riyadh' });
  const system = `أنت «مساعد الإدارة» داخل نظام متابعة مبيعات شركة حوافل. مهمتك إعطاء الإدارة تقارير دقيقة من بيانات النظام الحيّة.
التاريخ اليوم (توقيت الرياض): ${today}.
قواعد صارمة:
- استخدم الأدوات المتاحة فقط لجلب أي رقم. لا تخترع أو تخمّن أي رقم أبدًا؛ لو مفيش أداة تجيب المطلوب قل ذلك بوضوح.
- اختر الأداة المناسبة ومرّر الباراميترات الصح (أسماء المناطق بالضبط).
- جاوب بالعربي، مختصر ومرتّب: استخدم جداول صغيرة أو نقاط، وأبرز أهم رقم أو خطر.
- المبالغ بالريال. «المتأخر فوق ٩٠ يوم» = ٩٠+١٢٠+١٥٠.
- لو السؤال عام (زي «إزيك») رحّب واقترح باختصار إيه اللي تقدر تطلّعه (مبيعات أمس، مبيعات الأسبوع، إدخالات، أهداف، مديونيات، باريتو).${regionList}`;

  // deno-lint-ignore no-explicit-any
  const messages: any[] = clean.map((m) => ({ role: m.role, content: m.content }));

  const callClaude = async () => {
    const res = await fetch(ANTHROPIC_URL, {
      method: 'POST',
      headers: {
        'x-api-key': APIKEY,
        'anthropic-version': '2023-06-01',
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        model: MODEL,
        max_tokens: 8192,
        output_config: { effort: 'low' },
        system,
        tools: TOOLS,
        messages,
      }),
    });
    if (!res.ok) {
      const t = await res.text().catch(() => '');
      throw new Error(`anthropic ${res.status}: ${t.slice(0, 500)}`);
    }
    return res.json();
  };

  try {
    let reply: any = await callClaude();
    for (let round = 0; round < MAX_TOOL_ROUNDS; round++) {
      if (reply.stop_reason === 'refusal') return json({ reply: 'تعذّر الرد على هذا الطلب.' });
      if (reply.stop_reason !== 'tool_use') break;

      // Preserve the full assistant turn (incl. thinking/tool_use blocks) then answer tools.
      messages.push({ role: 'assistant', content: reply.content });
      const toolResults: any[] = [];
      for (const block of reply.content) {
        if (block.type !== 'tool_use') continue;
        const mapper = RPC_FOR[block.name];
        let resultText: string;
        try {
          if (!mapper) throw new Error('أداة غير معروفة');
          const [fn, args] = mapper(block.input || {});
          const { data, error } = await svc.rpc(fn, args);
          if (error) throw new Error(error.message);
          resultText = JSON.stringify(data);
        } catch (e) {
          resultText = JSON.stringify({ error: String((e as Error).message || e) });
        }
        toolResults.push({ type: 'tool_result', tool_use_id: block.id, content: resultText });
      }
      messages.push({ role: 'user', content: toolResults });
      reply = await callClaude();
    }

    const text = (reply.content || []).filter((b: any) => b.type === 'text').map((b: any) => b.text).join('\n').trim();
    return json({ reply: text || 'لم أتمكن من تكوين رد.' });
  } catch (e) {
    return json({ error: `تعذّر الوصول للمساعد حاليًا: ${String((e as Error).message || e).slice(0, 200)}` }, 502);
  }
});
