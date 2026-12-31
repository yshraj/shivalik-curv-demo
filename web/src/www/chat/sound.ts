/**
 * Two short recordings (CC0, see public/media/sfx/credits.txt) for a message leaving and an answer
 * arriving. Nothing is fetched or played until the visitor has opened the window, which is the click
 * browsers require before any sound.
 */
const MUTED = 'curv:chat-muted';
const VOLUME = { send: 0.3, receive: 0.25 };
type Name = keyof typeof VOLUME;

export function chatSound() {
  let context: AudioContext | null = null;
  const buffers = new Map<Name, Promise<AudioBuffer | null>>();
  let muted = false;
  try { muted = localStorage.getItem(MUTED) === '1'; } catch { /* private mode */ }

  function load(name: Name) {
    let buffer = buffers.get(name);
    if (!buffer) {
      buffer = fetch(`./media/sfx/${name}.mp3`)
        .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(r.status)))
        .then((data) => context!.decodeAudioData(data))
        .catch(() => null); // a missing sound is no reason to disturb the chat
      buffers.set(name, buffer);
    }
    return buffer;
  }

  return {
    get muted() { return muted; },
    toggle() {
      muted = !muted;
      try { localStorage.setItem(MUTED, muted ? '1' : '0'); } catch { /* not stored */ }
    },
    /** Call from a click or key press. */
    prime() {
      if (muted || !('AudioContext' in window)) return;
      context ??= new AudioContext();
      void context.resume();
      void load('send');
      void load('receive');
    },
    play(name: Name) {
      if (muted || document.hidden || !context) return;
      const asked = performance.now();
      void load(name).then((buffer) => {
        // a sound that arrives late is worse than none
        if (!buffer || !context || context.state !== 'running' || performance.now() - asked > 500) return;
        const source = context.createBufferSource();
        const gain = context.createGain();
        source.buffer = buffer;
        gain.gain.value = VOLUME[name];
        source.connect(gain).connect(context.destination);
        source.start();
      });
    },
  };
}
