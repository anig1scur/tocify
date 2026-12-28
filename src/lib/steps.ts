import {browser} from '$app/environment';

type Detail = Record<string, string | number | boolean | undefined>;

/** Announces on the page that something finished, as a `tocify:step` DOM event. The app itself doesn't listen. */
export function step(name: string, detail: Detail = {}) {
  if (browser) window.dispatchEvent(new CustomEvent('tocify:step', {detail: {...detail, name}}));
}

/** Announces the start of a longer job. Call the returned function when it ends; later calls do nothing. */
export function beginStep(name: string, detail: Detail = {}) {
  const startedAt = performance.now();
  let ended = false;
  step(`${name}_started`, detail);
  return (result: string, more: Detail = {}) => {
    if (ended) return;
    ended = true;
    step(`${name}_finished`, {...detail, ...more, result, seconds: (performance.now() - startedAt) / 1000});
  };
}
