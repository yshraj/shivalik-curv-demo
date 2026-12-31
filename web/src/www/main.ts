import { carousel } from './carousel';
import { chat } from './chat';
import { hero } from './hero';

const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;

const assistant = chat(reduceMotion);
hero(reduceMotion, assistant.hero);
document.querySelectorAll<HTMLElement>('[data-carousel]').forEach((el) => carousel(el, reduceMotion));
