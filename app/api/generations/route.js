import { NextResponse } from 'next/server';
import { getSupabaseServerClient } from '../../../lib/supabase/server';
import { getSupabaseAdminClient } from '../../../lib/supabase/admin';
import { createGenerationTicket } from '../../../lib/generation-ticket';

export const runtime = 'nodejs';
const MAX_PROMPT_LENGTH = 1200;
const ALLOWED_DURATIONS = [2, 3, 4];
const ALLOWED_ASPECTS = ['16:9', '9:16', '1:1'];

export async function GET() {
  const supabase = await getSupabaseServerClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return NextResponse.json({ error: 'Authentication required.' }, { status: 401 });

  const admin = getSupabaseAdminClient();
  const { data, error } = await admin.from('generations')
    .select('id,prompt,duration,aspect_ratio,status,error,created_at,video_path')
    .eq('user_id', user.id).order('created_at', { ascending: false }).limit(12);
  if (error) return NextResponse.json({ error: 'Could not load generations.' }, { status: 500 });

  const bucket = process.env.SUPABASE_STORAGE_BUCKET || 'generated-videos';
  const generations = await Promise.all((data || []).map(async item => {
    let video_url = null;
    if (item.status === 'completed' && item.video_path) {
      const { data: signed } = await admin.storage.from(bucket).createSignedUrl(item.video_path, 3600);
      video_url = signed?.signedUrl || null;
    }
    return { ...item, video_url };
  }));
  return NextResponse.json({ generations });
}

export async function POST(request) {
  const supabase = await getSupabaseServerClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return NextResponse.json({ error: 'Authentication required.' }, { status: 401 });

  let body;
  try { body = await request.json(); }
  catch { return NextResponse.json({ error: 'Invalid JSON body.' }, { status: 400 }); }

  const prompt = typeof body.prompt === 'string' ? body.prompt.trim() : '';
  const duration = Number(body.duration);
  const aspectRatio = body.aspect_ratio;
  if (!prompt || prompt.length > MAX_PROMPT_LENGTH) return NextResponse.json({ error: `Prompt must contain 1–${MAX_PROMPT_LENGTH} characters.` }, { status: 400 });
  if (!ALLOWED_DURATIONS.includes(duration)) return NextResponse.json({ error: 'Choose a supported duration.' }, { status: 400 });
  if (!ALLOWED_ASPECTS.includes(aspectRatio)) return NextResponse.json({ error: 'Choose a supported aspect ratio.' }, { status: 400 });

  const admin = getSupabaseAdminClient();
  const parsedLimit = Number.parseInt(process.env.DAILY_GENERATION_LIMIT || '2', 10);
  const dailyLimit = Number.isFinite(parsedLimit) ? Math.max(1, Math.min(10, parsedLimit)) : 2;
  const { data: generation, error: insertError } = await admin.rpc('create_generation_with_limit', {
    p_user_id: user.id, p_prompt: prompt, p_duration: duration, p_aspect_ratio: aspectRatio, p_daily_limit: dailyLimit
  }).maybeSingle();

  if (insertError) {
    if (insertError.message?.includes('DAILY_GENERATION_LIMIT_REACHED')) {
      return NextResponse.json({ error: `Daily app limit reached (${dailyLimit} generations). Try again tomorrow.` }, { status: 429 });
    }
    return NextResponse.json({ error: 'Could not create generation.' }, { status: 500 });
  }
  if (!generation) return NextResponse.json({ error: 'Could not create generation.' }, { status: 500 });

  try {
    const ticket = createGenerationTicket({ generationId: generation.id, userId: user.id });
    return NextResponse.json({ generation, ticket });
  } catch {
    await admin.from('generations').update({ status: 'failed', error: 'Generation ticket service is not configured.' }).eq('id', generation.id).eq('user_id', user.id);
    return NextResponse.json({ error: 'Generation service is not configured.' }, { status: 503 });
  }
}
