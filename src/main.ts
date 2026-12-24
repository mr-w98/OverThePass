import { Game } from './game/Game';

const reason = (): string => {
  const supported = document.createElement('canvas').getContext('webgl2') !== null;

  if (supported) return '네트워크 연결이 끊어졌다면 다시 연결한 뒤 불러오세요.';

  return '이 브라우저에서는 3D 화면을 열 수 없습니다. 설정에서 하드웨어 가속을 켠 뒤 다시 불러오거나, 다른 브라우저로 열어 주세요.';
};

const launch = async (): Promise<void> => {
  const canvas = document.getElementById('view') as HTMLCanvasElement;

  try {
    const game = new Game(canvas);
    await game.load();
  } catch (error) {
    console.error(error);
    document.body.dataset.screen = 'failed';
    const text = document.getElementById('failure-text');
    if (text) text.textContent = reason();
  }
};

void launch();
