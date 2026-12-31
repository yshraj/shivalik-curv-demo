import { carousel } from './carousel';
import { hero } from './hero';

const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;

hero(reduceMotion);
document.querySelectorAll<HTMLElement>('[data-carousel]').forEach((el) => carousel(el, reduceMotion));
