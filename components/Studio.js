'use client';

import { useEffect, useMemo, useState } from 'react';
import { Client } from '@gradio/client';
import { useRouter } from 'next/navigation';
import { getSupabaseBrowserClient } from '../lib/supabase/browser';
import styles from './Studio.module.css';

const EXAMPLES = [
  'A lone warrior stands on a shattered mountain as a golden energy aura erupts around him, rocks levitate, cinematic anime lighting.',
  'A futuristic city at night, a low flying camera passes between neon skyscrapers as rain reflects the lights.',
  'A tiny astronaut explores a glowing alien forest filled with floating spores and enormous bioluminescent plants.'
];

export default function Studio() {
  const router = useRouter();
  const supabase = useMemo(() => getSupabaseBrowserClient(), []);
  const [user, setUser] = useState(null);
  const [prompt, setPrompt] = useState('');
  const [seconds, setSeconds] = useState(2);
  const [aspect, setAspect] = useState('16:9');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [generations, setGenerations] = useState([]);
  const [activeId, setActiveId] = useState(null);

  useEffect(() => {
    let alive = true;
    supabase.auth.getUser().then(({ data }) => {
      if (!alive) return;
      if (!data.user) router.replace('/login');
      else setUser(data.user);
    });
    return () => { alive = false; };
  }, [router, supabase]);

  async function loadGenerations() {
    const response = await fetch('/api/generations', { cache: 'no-store' });
    if (response.status === 401) { router.replace('/login'); return; }
    if (response.ok) {
      const data = await response.json();
      setGenerations(data.generations || []);
    }
  }

  useEffect(() => {
    if (!user) return;
    loadGenerations();
    const timer = setInterval(loadGenerations, 5000);
    return () => clearInterval(timer);
  }, [user]);

  async function generate(event) {
    event.preventDefault();
    if (!prompt.trim() || busy) return;
    setBusy(true);
    setMessage('Preparing your generation…');
    try {
      const response = await fetch('/api/generations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prompt: prompt.trim(), duration: seconds, aspect_ratio: aspect })
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Could not create generation.');
      setActiveId(data.generation.id);
      setMessage('Connecting to the free GPU queue…');
      const spaceId = process.env.NEXT_PUBLIC_HF_SPACE_ID;
      if (!spaceId) throw new Error('NEXT_PUBLIC_HF_SPACE_ID is not configured.');
      const client = await Client.connect(spaceId);
      const submission = client.submit('/generate', [prompt.trim(), seconds, aspect, data.generation.id, data.ticket]);
      setMessage('Your video is queued. You can leave this tab open while the GPU works.');
      (async () => {
        for await (const event of submission) {
          if (event?.type === 'status' && event.stage === 'error') {
            throw new Error(event.message || 'The GPU job could not be completed.');
          }
        }
        await loadGenerations();
      })().catch(error => setMessage(error.message || 'The GPU job could not be completed.'));
      await loadGenerations();
    } catch (error) {
      setMessage(error.message || 'Something went wrong.');
      setBusy(false);
    }
  }

  useEffect(() => {
    if (!activeId) return;
    let cancelled = false;
    async function checkActive() {
      const response = await fetch(`/api/generations/${activeId}`, { cache: 'no-store' });
      if (!response.ok) return;
      const data = await response.json();
      if (cancelled) return;
      if (data.generation.status === 'completed') {
        setMessage('Your video is ready.');
        setBusy(false);
        setActiveId(null);
        await loadGenerations();
      } else if (['failed', 'rejected'].includes(data.generation.status)) {
        setMessage(data.generation.error || 'Video generation failed.');
        setBusy(false);
        setActiveId(null);
        await loadGenerations();
      }
    }
    const timer = setInterval(checkActive, 4000);
    checkActive();
    return () => { cancelled = true; clearInterval(timer); };
  }, [activeId]);

  async function signOut() {
    await supabase.auth.signOut();
    router.replace('/login');
  }

  if (!user) return <main className={styles.loading}>Loading your studio…</main>;

  return (
    <main className={styles.shell}>
      <aside className={styles.sidebar}>
        <a href="/" className={styles.brand}>ELVO<span>AI</span></a>
        <div className={styles.sideLabel}>WORKSPACE</div>
        <div className={styles.navActive}>✦ <span>Video studio</span></div>
        <div className={styles.sideLabel}>LIBRARY</div>
        <div className={styles.navItem}>▤ <span>My generations</span></div>
        <div className={styles.sidebarBottom}>
          <div className={styles.avatar}>{user.email?.[0]?.toUpperCase() || 'E'}</div>
          <div className={styles.userInfo}><strong>{user.email}</strong><small>Free GPU access</small></div>
          <button onClick={signOut} className={styles.signOut}>↗</button>
        </div>
      </aside>
      <section className={styles.main}>
        <header className={styles.topbar}>
          <div><span className={styles.breadcrumb}>Studio</span><span className={styles.slash}> / </span>Text to video</div>
          <div className={styles.status}><i /> GPU provider connected through Hugging Face</div>
        </header>
        <div className={styles.content}>
          <div className={styles.heading}>
            <div><p className={styles.kicker}>OPEN-SOURCE VIDEO CREATION</p><h1>Imagine it. <span>Generate it.</span></h1><p className={styles.intro}>Create short cinematic clips with open-weight AI video models.</p></div>
            <div className={styles.modelTag}><span>✦</span> LTX-Video · ZeroGPU</div>
          </div>
          <div className={styles.workspace}>
            <form className={styles.editor} onSubmit={generate}>
              <div className={styles.editorHeader}><strong>Describe your video</strong><span>TEXT TO VIDEO</span></div>
              <textarea value={prompt} onChange={e => setPrompt(e.target.value)} maxLength={1200} placeholder="Describe the scene, subject, movement, camera and visual style…" required />
              <div className={styles.examples}><span>Try a prompt</span>{EXAMPLES.map((example, index) => <button type="button" key={index} onClick={() => setPrompt(example)}>Example {index + 1}</button>)}</div>
              <div className={styles.controls}>
                <label>Duration<select value={seconds} onChange={e => setSeconds(Number(e.target.value))}><option value={2}>2 seconds</option><option value={3}>3 seconds</option><option value={4}>4 seconds</option></select></label>
                <label>Aspect ratio<select value={aspect} onChange={e => setAspect(e.target.value)}><option value="16:9">Landscape · 16:9</option><option value="9:16">Portrait · 9:16</option><option value="1:1">Square · 1:1</option></select></label>
              </div>
              <div className={styles.generateRow}><span>Free shared GPU · daily quota applies</span><button disabled={busy || !prompt.trim()} type="submit">{busy ? 'Generating…' : '✦ Generate video'}</button></div>
              {message && <p className={styles.message}>{message}</p>}
            </form>
            <div className={styles.preview}>
              <div className={styles.previewTop}><span>OUTPUT PREVIEW</span><span className={styles.liveDot}>● READY</span></div>
              <div className={styles.previewCanvas}><div className={`${styles.orbit} ${styles.orbitOne}`} /><div className={`${styles.orbit} ${styles.orbitTwo}`} /><div className={styles.previewSymbol}>✦</div><strong>Your next scene<br />starts here.</strong><p>Write a prompt and generate your first clip.</p></div>
              <div className={styles.previewFoot}><span>Model: LTX-Video</span><span>Open weights</span></div>
            </div>
          </div>
          <section className={styles.history}>
            <div className={styles.historyHead}><div><p className={styles.kicker}>YOUR CREATIVE LIBRARY</p><h2>Recent generations</h2></div><span>{generations.length} items</span></div>
            {generations.length === 0 ? <div className={styles.empty}>Your generated videos will appear here.</div> : (
              <div className={styles.grid}>{generations.map(item => (
                <article className={styles.videoCard} key={item.id}>
                  {item.status === 'completed' && item.video_url ? <video src={item.video_url} controls playsInline /> : <div className={styles.videoPlaceholder}><span>{item.status === 'failed' ? 'Generation failed' : item.status}</span></div>}
                  <div className={styles.videoMeta}><p>{item.prompt}</p><small>{item.duration}s · {item.aspect_ratio} · {new Date(item.created_at).toLocaleString()}</small></div>
                </article>
              ))}</div>
            )}
          </section>
          <footer className={styles.footer}>ELVO AI STUDIO <span>Built with open-source video models</span></footer>
        </div>
      </section>
    </main>
  );
}
