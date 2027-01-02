import { useEffect } from 'react';
import { dictionaryFor, isLanguage, preferred, translateWith } from '../../lib/features/translate';

const STORED = 'portal-language';
const CHANGED = 'portal:language';
// What people wrote stays as they wrote it.
const LEFT = 'script, style, code, [translate="no"], .pt-text, .comment-text, .notranslate';
const ATTRIBUTES = ['placeholder', 'aria-label', 'title', 'alt'];

export function currentLanguage() {
  try {
    const stored = localStorage.getItem(STORED);
    if (isLanguage(stored)) return stored;
  } catch {
    // No storage here: go by what the browser asks for.
  }
  return preferred(navigator.languages || [navigator.language]);
}
export function applyLanguage(code) {
  try {
    localStorage.setItem(STORED, code);
  } catch {
    // It still changes for this visit.
  }
  window.dispatchEvent(new CustomEvent(CHANGED, { detail: code }));
}

// Swaps the page's English for the viewer's language, in place, as React draws
// it. React keeps the text it last wrote and never reads the page back, so its
// own next change arrives here as a change and is translated again.
//
// React writes '{done} of {all} watched' as four pieces of text. They are
// joined, translated as one phrase, and put back in the first piece with the
// rest left empty; what each piece said in English is remembered.
function translatePage(dictionary) {
  const english = new WeakMap(); // text node -> what React wrote
  const written = new WeakMap(); // text node -> what was put there instead
  const attributes = new Map(); // element -> { attribute: [english, written] }

  const phrase = (nodes) => {
    for (const node of nodes) if (written.get(node) !== node.data) english.set(node, node.data);
    const whole = nodes.map((node) => english.get(node)).join('');
    const translated = translateWith(dictionary, whole);
    nodes.forEach((node, i) => {
      const next = translated === null ? english.get(node) : i ? '' : translated;
      written.set(node, next);
      if (node.data !== next) node.data = next;
    });
  };
  const within = (element) => {
    let run = [];
    // The prompt in an empty text box is ours; what is typed in it is not.
    const children = element.localName === 'textarea' ? [] : [...element.childNodes, null];
    for (const child of children) {
      // React puts a blank comment between two pieces of server-drawn text.
      if (child?.nodeType === Node.COMMENT_NODE && !child.data.trim()) continue;
      if (child?.nodeType === Node.TEXT_NODE) run.push(child);
      else if (run.length) {
        phrase(run);
        run = [];
      }
    }
    for (const name of ATTRIBUTES) {
      const now = element.getAttribute?.(name);
      if (!now) continue;
      const known = attributes.get(element)?.[name];
      if (known && known[1] === now) continue;
      const next = translateWith(dictionary, now);
      if (next === null) continue;
      attributes.set(element, { ...attributes.get(element), [name]: [now, next] });
      element.setAttribute(name, next);
    }
  };
  const visit = (root) => {
    const element = root.nodeType === Node.ELEMENT_NODE ? root : root.parentElement;
    if (!element || element.closest(LEFT)) return;
    within(element);
    if (root !== element) return;
    const walker = document.createTreeWalker(element, NodeFilter.SHOW_ELEMENT, (el) =>
      el.matches(LEFT) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT
    );
    while (walker.nextNode()) within(walker.currentNode);
  };

  const watch = () =>
    observer.observe(document.body, {
      subtree: true,
      childList: true,
      characterData: true,
      attributes: true,
      attributeFilter: ATTRIBUTES,
    });
  const observer = new MutationObserver((changes) => {
    const seen = new Set();
    for (const change of changes) {
      if (change.type === 'childList') {
        seen.add(change.target);
      } else seen.add(change.type === 'characterData' ? change.target.parentElement : change.target);
    }
    observer.disconnect();
    for (const node of seen) if (node?.isConnected) visit(node);
    watch();
  });
  visit(document.body);
  watch();

  return () => {
    observer.disconnect();
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const node = walker.currentNode;
      if (english.has(node) && written.get(node) === node.data) node.data = english.get(node);
    }
    for (const [element, names] of attributes) {
      for (const [name, [before, after]] of Object.entries(names)) {
        if (element.getAttribute(name) === after) element.setAttribute(name, before);
      }
    }
  };
}

// Mounted once, in _app. The admin pages are in English only.
export default function Translate({ path }) {
  const on = !path.startsWith('/admin');
  useEffect(() => {
    if (!on) return undefined;
    let stop = () => {};
    let wanted;
    const apply = async (code) => {
      wanted = code;
      stop();
      stop = () => {};
      document.documentElement.lang = code;
      const dictionary = await dictionaryFor(code).catch(() => null);
      if (dictionary && wanted === code) stop = translatePage(dictionary);
    };
    apply(currentLanguage());
    const change = (event) => apply(event.detail);
    window.addEventListener(CHANGED, change);
    return () => {
      wanted = null;
      window.removeEventListener(CHANGED, change);
      stop();
      document.documentElement.lang = 'en';
    };
  }, [on]);
  return null;
}
