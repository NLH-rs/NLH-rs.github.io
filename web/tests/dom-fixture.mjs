// Minimal tree and events for shared controls. No layout or browser default actions.
export class Node extends EventTarget {
  children = [];
  attrs = new Map();
  dataset = {};
  style = { setProperty() {}, removeProperty() {} };
  value = '';
  checked = false;
  hidden = false;
  disabled = false;
  classList = {
    contains: (name) => (this.getAttribute('class') ?? '').split(/\s+/).includes(name),
    toggle: (name, on) => {
      const names = new Set((this.getAttribute('class') ?? '').split(/\s+/).filter(Boolean));
      (on ?? !names.has(name)) ? names.add(name) : names.delete(name);
      this.setAttribute('class', [...names].join(' '));
    },
    add: (name) => this.classList.toggle(name, true),
    remove: (name) => this.classList.toggle(name, false),
  };

  constructor(tag) { super(); this.tag = tag; }
  get firstChild() { return this.children[0]; }
  get firstElementChild() { return this.children.find((child) => child instanceof Node); }
  get id() { return this.getAttribute('id') ?? ''; }
  set id(value) { this.setAttribute('id', value); }
  append(...children) {
    for (const child of children) {
      if (child instanceof Node) child.parentNode = this;
      this.children.push(child);
    }
  }
  replaceChildren(...children) {
    for (const child of this.children) if (child instanceof Node) child.parentNode = null;
    this.children = [];
    this.append(...children);
  }
  contains(node) { return node === this || this.children.some((child) => child instanceof Node && child.contains(node)); }
  get isConnected() { return document.body.contains(this); }
  getClientRects() { return this.isConnected ? [{}] : []; }
  remove() {
    if (!this.parentNode) return;
    this.parentNode.children = this.parentNode.children.filter((child) => child !== this);
    this.parentNode = null;
  }
  before(...nodes) { this.#beside(0, nodes); }
  after(...nodes) { this.#beside(1, nodes); }
  #beside(offset, nodes) {
    for (const node of nodes) node.parentNode = this.parentNode;
    this.parentNode.children.splice(this.parentNode.children.indexOf(this) + offset, 0, ...nodes);
  }
  replaceWith(next) {
    next.parentNode = this.parentNode;
    this.parentNode.children[this.parentNode.children.indexOf(this)] = next;
    this.parentNode = null;
  }
  showModal() { this.open = true; }
  showPopover() { this.open = true; }
  hidePopover() { this.open = false; }
  matches(selector) { return selector === ':popover-open' && this.open === true; }
  getBoundingClientRect() { return { left: 0, right: 0, top: 0, bottom: 0, width: 0, height: 0 }; }
  close() {
    if (!this.open) return;
    this.open = false;
    this.dispatchEvent(new Event('close'));
  }
  setAttribute(key, value) { this.attrs.set(key, value); }
  hasAttribute(key) { return this.attrs.has(key); }
  getAttribute(key) { return this.attrs.get(key) ?? null; }
  removeAttribute(key) { this.attrs.delete(key); }
  toggleAttribute(key, on) { on ? this.attrs.set(key, '') : this.attrs.delete(key); }
  closest(selector) {
    if (selector[0] === '.' && this.classList.contains(selector.slice(1))) return this;
    return this.parentNode?.closest?.(selector) ?? null;
  }
  focus() { document.activeElement = this; }
  click() { if (!this.disabled) this.dispatchEvent(new Event('click')); }
  querySelector(selector) { return this.querySelectorAll(selector)[0]; }
  querySelectorAll(selector) {
    if (selector === ':scope > svg.icon') return this.children.filter((n) => n.tag === 'svg' && n.classList.contains('icon'));
    const matches = (node) => selector.split(',').some((part) => {
      const attr = part.match(/^(?:([\w-]+))?\[([\w-]+)(?:="([^"]+)")?\]$/);
      return attr ? (!attr[1] || node.tag === attr[1]) && (attr[3] === undefined ? node.hasAttribute(attr[2]) : (node.getAttribute(attr[2]) ?? node[attr[2]]) === attr[3])
        : part[0] === '.' ? node.classList.contains(part.slice(1)) : node.tag === part;
    });
    return this.children.flatMap((node) => node instanceof Node ? [...(matches(node) ? [node] : []), ...node.querySelectorAll(selector)] : []);
  }
  get textContent() { return this.children.map((child) => child instanceof Node ? child.textContent : child).join(''); }
  set textContent(value) { this.replaceChildren(value); }
}
