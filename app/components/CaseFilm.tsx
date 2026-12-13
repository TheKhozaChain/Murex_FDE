"use client";

import { useRef } from "react";

export function CaseFilm() {
  const dialog = useRef<HTMLDialogElement>(null);
  const player = useRef<HTMLVideoElement>(null);
  function watch() {
    dialog.current?.showModal();
    if (player.current) {
      player.current.currentTime = 0;
      void player.current.play().catch(() => { /* Native playback controls stay available. */ });
    }
  }
  return <>
    <button className="tour-link" onClick={watch}>▶ Watch case · 24s</button>
    <dialog className="case-film" aria-labelledby="film-heading" ref={dialog} onClose={() => player.current?.pause()}>
      <div><h2 id="film-heading">HVB-2847 · FX recovery</h2>
        <button onClick={() => dialog.current?.close()}>Close ×</button></div>
      <video ref={player} controls playsInline muted preload="none" width="1280" height="720"
        aria-label="Animated synthetic FX investigation with on-screen text" src="/media/fx-recovery.mp4" />
      <details><summary>Read the case</summary>
        <p>The APAC risk batch passed, yet FX delta rose 18.4%. USD/JPY accounted for 93% of the move.
          The observation was 47 hours older than the freshness cutoff, affecting three positions worth AUD 12.8m in exposure.
          An analyst approved a simulated refresh and scoped risk rerun. The simulator released the report after
          all five checks passed and recorded the outcome in the audit trail.</p>
      </details>
    </dialog>
  </>;
}
