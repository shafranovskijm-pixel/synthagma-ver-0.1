import { forwardRef, useImperativeHandle, useRef, useState } from "react";
import { Icon } from "./Icons";

const source = "/journey/film-public.mp4";
const chapters = [
  ["Магазин", 2.64], ["Курс с ИИ", 7.64], ["Доступ", 34.24],
  ["Урок и тест", 38.64], ["Документы", 45.04],
] as const;

export interface FilmControls { play: (seconds: number) => void }

export const JourneyFilm = forwardRef<FilmControls>(function JourneyFilm(_, ref) {
  const dialog = useRef<HTMLDialogElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const pending = useRef<number | null>(null);
  const [chapter, setChapter] = useState(0);
  const [problem, setProblem] = useState(false);

  function play(seconds: number) {
    const player = video.current;
    if (!player || !dialog.current) return;
    if (!dialog.current.open) dialog.current.showModal();
    setProblem(false);
    // Keep the first play() in the click gesture on mobile. Do not fetch a
    // poster, metadata or a single byte of video before opening the dialog.
    if (!player.getAttribute("src")) {
      player.poster = "/journey/poster.jpg";
      player.src = source;
    }
    if (player.readyState >= 1) player.currentTime = seconds;
    else pending.current = seconds;
    player.play().catch(error => {
      if (error.name !== "AbortError" && dialog.current?.open) setProblem(true);
    });
  }
  useImperativeHandle(ref, () => ({ play }));

  return (
    <dialog ref={dialog} id="player" aria-label="Фильм о СИНТАГМЕ"
      onClose={() => {
        pending.current = null;
        video.current?.pause();
      }}
      onClick={event => {
        if (event.target !== event.currentTarget) return;
        const bounds = event.currentTarget.getBoundingClientRect();
        if (event.clientY < bounds.top || event.clientY > bounds.bottom ||
            event.clientX < bounds.left || event.clientX > bounds.right) event.currentTarget.close();
      }}>
      <div className="control">
        <span>СИНТАГМА&ensp; / &ensp;От курса до выпуска</span>
        <button className="round" id="close" aria-label="Закрыть фильм" onClick={() => dialog.current?.close()}><Icon name="cross" /></button>
      </div>
      <video ref={video} id="film" aria-label="От курса до выпуска. Демонстрация с экранными подписями"
        width="1920" height="1080" preload="none" playsInline controls
        onLoadedMetadata={event => {
          if (pending.current !== null) event.currentTarget.currentTime = pending.current;
          pending.current = null;
        }}
        onPlaying={() => setProblem(false)} onError={() => setProblem(true)}
        onTimeUpdate={({ currentTarget }) => {
          const index = chapters.findIndex(([, seconds]) => seconds > currentTarget.currentTime);
          setChapter(index === -1 ? chapters.length - 1 : Math.max(0, index - 1));
        }}
      />
      {problem && <p id="problem" role="status">Нажмите кнопку воспроизведения или <a href={source}>откройте MP4</a>.</p>}
      <div className="links" aria-label="Перейти к главе">
        {chapters.map(([name, time], i) => <button key={name}
          aria-current={i === chapter ? "step" : undefined} className={i === chapter ? "active" : undefined}
          onClick={() => play(time)}>{name}</button>)}
        <a href={source} download="СИНТАГМА.mp4">Скачать MP4 ↓</a>
      </div>
    </dialog>
  );
});
