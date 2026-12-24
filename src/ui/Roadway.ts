import { TITLE, traceLettering } from '../road/lettering';
import { element } from './dom';

const EYE = 1.47;
const PITCH = (17.03 * Math.PI) / 180;
const NEAR = 0.9;
const FAR = 420;
const CROWN = 0.0172;
const PAINT = '#e7e9de';
const LINES = [
  { offset: -1.6, half: 0.066 },
  { offset: 1.6, half: 0.052 },
];

export class Roadway {
  private readonly root = element('roadway');
  private readonly painter = this.root.querySelector('g') as SVGGElement;
  private readonly title = this.root.querySelector('canvas') as HTMLCanvasElement;
  private horizon = 0.3;
  private value = 0;

  constructor(private fieldOfView: number) {
    this.letter();
    this.draw();
  }

  private letter(): void {
    const context = this.title.getContext('2d');
    if (!context) return;

    const { width, height } = this.title;
    context.clearRect(0, 0, width, height);
    context.fillStyle = PAINT;
    traceLettering(context, TITLE, { left: 0, far: TITLE.far, across: width / TITLE.width, along: height / (TITLE.far - TITLE.near) });
    context.fill('evenodd');
  }

  draw(fieldOfView = this.fieldOfView): void {
    this.fieldOfView = fieldOfView;
    const width = innerWidth;
    const height = innerHeight;
    const focal = 1 / Math.tan((fieldOfView * Math.PI) / 360);
    const aspect = width / height;

    const project = (lateral: number, ahead: number): string => {
      const eye = EYE + lateral * CROWN;
      const depth = ahead * Math.cos(PITCH) + eye * Math.sin(PITCH);
      const rise = ahead * Math.sin(PITCH) - eye * Math.cos(PITCH);
      const x = ((lateral / depth) * focal) / aspect;
      const y = (rise / depth) * focal;

      return (((x + 1) / 2) * width).toFixed(1) + ' ' + (((1 - y) / 2) * height).toFixed(1);
    };

    this.horizon = (1 - Math.tan(PITCH) * focal) / 2;
    this.painter.replaceChildren(
      ...LINES.map(({ offset, half }) => {
        const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
        path.setAttribute('d', 'M' + [project(offset - half, NEAR), project(offset - half, FAR), project(offset + half, FAR), project(offset + half, NEAR)].join('L') + 'z');

        return path;
      }),
    );
    this.lay(width, height, focal, aspect);
    this.paint(this.value);
  }

  private lay(width: number, height: number, focal: number, aspect: number): void {
    const { near, far } = TITLE;
    const across = TITLE.width / this.title.width;
    const along = -(far - near) / this.title.height;

    const point = (lateral: number, ahead: number, eye: number): [number, number, number] => {
      const depth = ahead * Math.cos(PITCH) + eye * Math.sin(PITCH);
      const rise = ahead * Math.sin(PITCH) - eye * Math.cos(PITCH);

      return [(width / 2) * (depth + (lateral * focal) / aspect), (height / 2) * (depth - rise * focal), depth];
    };

    const right = point(across, 0, across * CROWN);
    const down = point(0, along, 0);
    const corner = point(-TITLE.width / 2, far, EYE - (TITLE.width / 2) * CROWN);
    const column = ([x, y, w]: [number, number, number]): number[] => [x, y, 0, w];

    this.title.style.transform = 'matrix3d(' + [...column(right), ...column(down), 0, 0, 1, 0, ...column(corner)].map((value) => value.toFixed(8)).join(',') + ')';
  }

  paint(value: number): void {
    this.value = value;
    const travel = (1 - this.horizon) * 100 * value + (value > 0 ? 3 : 0);
    this.root.style.setProperty('--painted', (travel / 1.12).toFixed(2));
  }
}
