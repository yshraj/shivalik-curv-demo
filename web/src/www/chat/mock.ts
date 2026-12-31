/**
 * DEVELOPMENT MOCK. This is not an AI and calls no service: it matches keywords and returns
 * prepared text. Used only when no backend URL is configured (see ./provider.ts).
 *
 * Every statement comes from research/project_facts.md or from the copy on the page itself.
 * Keep it that way: when the project does not know something, the answer says so.
 */
import type { ChatLink, ChatProvider, ChatReply } from './provider';

const OFFICIAL: ChatLink = { label: 'Official Shivalik CURV page', href: 'https://shivalikgroup.com/projects/curv' };
const RERA: ChatLink = { label: 'GujRERA portal', href: 'https://gujrera.gujarat.gov.in/' };

interface Topic { ask: string; match: RegExp; text: string; next: string[]; link?: ChatLink }

// Order matters: the first topic that matches wins, so narrow topics come before broad ones.
const TOPICS: Record<string, Topic> = {
  price: {
    ask: 'What sizes and prices are listed?',
    match: /\b(price|prices|pricing|cost|how much|budget|sq ?ft|size|sizes|area|unit|units)\b/i,
    text: 'The listing shows offices from 997 to 15,570 sq ft, with ₹2.38 Cr all inclusive. The architect describes 388 units. Prices and availability change, so please confirm them with the developer.',
    next: ['floorplate', 'visit', 'status'], link: OFFICIAL,
  },
  visit: {
    ask: 'How can I arrange a visit?',
    match: /\b(visit|book|contact|call|phone|email|expert|sales|buy|invest|enquir|inquir|brochure)/i,
    text: 'I cannot take bookings or contact details. The official project page is the place to book a visit or talk to an expert.',
    next: ['price', 'status'], link: OFFICIAL,
  },
  walkthrough: {
    ask: 'How do I use the 3D walkthrough?',
    match: /\b(3d|walk ?through|tour|model|rotate|interior view|look around)\b/i,
    text: 'Choose "Enter 3D Walkthrough" at the top of the page. Scroll to move between viewpoints and drag to look around. It is a concept model, so details can differ from the finished building.',
    next: ['architecture', 'atrium'],
  },
  atrium: {
    ask: 'Tell me about the atrium.',
    match: /\b(atrium|void|daylight|light well)\b/i,
    text: 'A central atrium about 107 m (350 ft) high runs through the tower. It opens from a green terrace at level 3 and brings daylight into the core.',
    next: ['floorplate', 'materials', 'amenities'],
  },
  materials: {
    ask: 'Tell me about the design and materials.',
    match: /\b(material|facade|façade|glass|glazing|exoskeleton|frame|concrete|cladding|skin)/i,
    text: 'A white exoskeleton frame wraps dark blue-grey, high-performance reflective glazing. The frame follows the twist, so it reads differently from each side. The exact glass specification has not been published.',
    next: ['twist', 'atrium', 'sustainability'],
  },
  sustainability: {
    ask: 'What about sustainability?',
    match: /\b(sustain|green building|energy|solar|rainwater|environment|eco)/i,
    text: "The architect lists energy-efficient cooling, solar panels, rainwater harvesting and daylighting. I don't have certification or performance figures.",
    next: ['materials', 'amenities'],
  },
  twist: {
    ask: 'What makes this project unique?',
    match: /\b(unique|special|different|twist|twisted|twisting|shape|rotat|lean|curve|form)/i,
    text: "It is presented as India's first twisted tower. The floor plates turn around a fixed core, about 38 degrees in total from base to top. That figure is our reading of the architect's drawings. The architect also describes a lean of 20 to 25 m.",
    next: ['materials', 'structure', 'height'],
  },
  structure: {
    ask: 'How is the structure organised?',
    match: /\b(structur|core|column|engineer|lift|elevator)/i,
    text: 'A central service core is the backbone, and a perimeter exoskeleton frame surrounds it. This keeps the office floor plates column-free. The high-speed lifts sit in the core.',
    next: ['floorplate', 'twist'],
  },
  floorplate: {
    ask: 'What are the office floors like?',
    match: /\b(office|floor ?plate|workspace|layout|work)/i,
    text: 'These are commercial offices on column-free floor plates, so layouts can be changed without working around columns. The exact plate dimensions are not published.',
    next: ['price', 'amenities', 'atrium'],
  },
  height: {
    ask: 'How tall is the tower?',
    match: /\b(tall|height|high|floors?|storeys?|stories|levels?|metres?|meters?|basement)\b/i,
    text: 'About 117 to 120 m: ground plus 31 floors, above four basement levels.',
    next: ['twist', 'atrium'],
  },
  amenities: {
    ask: 'What amenities are planned?',
    match: /\b(amenit|facilit|cafe|cafeteria|parking|conference|security|ev\b|charging|retail|terrace|restaurant)/i,
    text: 'The listed amenities include a cafeteria, conference rooms, parking, high-speed lifts, 24/7 security, power backup, fire safety, smart building systems, EV charging, retail and a landscaped podium. A rooftop terrace with a restaurant is also described.',
    next: ['atrium', 'location', 'price'],
  },
  location: {
    ask: 'Where is it located?',
    match: /\b(where|location|located|gift|gandhinagar|ahmedabad|gujarat|metro|address|near)\b/i,
    text: 'CURV is in GIFT City, Gandhinagar, Gujarat.',
    next: ['status', 'amenities'],
  },
  status: {
    ask: 'What is the construction status?',
    match: /\b(status|ready|complet|possession|handover|construction|built|when|rera|registration|legal)/i,
    text: "It is under construction. The RERA registration number is CAA12514. Published completion dates disagree, so I won't quote one. Please check the RERA record.",
    next: ['visit', 'team'], link: RERA,
  },
  team: {
    ask: 'Who designed and builds it?',
    match: /\b(who|architect|designer|designed|developer|builder|ini|shivalik group|team|consultant)\b/i,
    text: 'INI Design Studio is the architect, with Jayesh Hariyani as principal. Shivalik Group is the developer.',
    next: ['twist', 'status'],
  },
  architecture: {
    ask: 'Explore the architecture.',
    match: /\b(architect|design|building)/i,
    text: 'The tower has a D-shaped plan that turns as it rises around a fixed core. A white frame outside carries the twist, and a tall atrium brings light to the middle.',
    next: ['twist', 'materials', 'atrium'],
  },
  about: {
    ask: 'Tell me about CURV.',
    match: /\b(about|curv|overview|project|tower|tell me)\b/i,
    text: 'Shivalik CURV is a Grade-A commercial office tower under construction in GIFT City, Gandhinagar. It has a twisting form of about 117 to 120 m, designed by INI Design Studio for Shivalik Group.',
    next: ['architecture', 'twist', 'location'],
  },
};

const chips = (ids: string[], asked: Set<string>) =>
  ids.filter((id) => !asked.has(TOPICS[id].ask)).slice(0, 3).map((id) => TOPICS[id].ask);

function answer(message: string, asked: Set<string>): ChatReply {
  asked.add(message);
  // a suggestion chip is an exact question; typed text goes through the keywords
  const topic = Object.values(TOPICS).find((t) => t.ask === message) ?? Object.values(TOPICS).find((t) => t.match.test(message));
  if (topic) return { text: topic.text, link: topic.link, suggestions: chips(topic.next, asked) };
  if (/^\s*(hi|hello|hey|namaste|good (morning|afternoon|evening))\b/i.test(message)) {
    return { text: 'Hello. Ask me about the tower, its design, location or amenities.', suggestions: chips(['about', 'architecture', 'location'], asked) };
  }
  if (/\b(thanks?|thank you|great|bye)\b/i.test(message)) return { text: "You're welcome.", suggestions: [] };
  return {
    text: "I don't have information about that. I can help with the tower's design, floors, atrium, amenities, location and status. For anything else, please check with the developer.",
    suggestions: chips(['about', 'twist', 'amenities', 'location'], asked), link: OFFICIAL,
  };
}

const asked = new Set<string>();

export const mockProvider: ChatProvider = {
  notice: 'Prepared answers, not live AI',
  reset() { asked.clear(); },
  reply(message, signal) {
    const reply = answer(message, asked);
    const wait = Math.min(1400, 450 + reply.text.length * 3);
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => resolve(reply), wait);
      signal.addEventListener('abort', () => { clearTimeout(timer); reject(signal.reason); }, { once: true });
    });
  },
};
