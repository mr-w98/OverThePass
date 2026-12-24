export const LENS = {
  near: 0.1,
  close: 0.05,
};

export const cornerReach = (near: number, fieldOfView: number, aspect: number): number => {
  const tangent = Math.tan((fieldOfView * Math.PI) / 360);

  return near * Math.sqrt(1 + tangent * tangent * (1 + aspect * aspect));
};
