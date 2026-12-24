export const element = <T extends HTMLElement>(id: string): T => {
  const found = document.getElementById(id);

  if (!found) throw new Error('#' + id);

  return found as T;
};

export const create = <K extends keyof HTMLElementTagNameMap>(tag: K, className = '', text = ''): HTMLElementTagNameMap[K] => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;

  return node;
};

export const createCursor = (): SVGSVGElement => {
  const space = 'http://www.w3.org/2000/svg';
  const post = document.createElementNS(space, 'svg');
  const shape = document.createElementNS(space, 'use');
  post.setAttribute('class', 'cursor');
  post.setAttribute('viewBox', '-4 -4 22 68');
  post.setAttribute('aria-hidden', 'true');
  shape.setAttribute('href', '#post');
  post.append(shape);

  return post;
};

export const createKeys = (names: readonly string[]): HTMLElement[] => {
  return names.map((name) => create('kbd', '', name));
};
