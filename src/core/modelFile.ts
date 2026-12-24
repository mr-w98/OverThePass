const TEXT = import.meta.env.MODE === 'artifact';

const fromText = (lines: string[]): ArrayBuffer => {
  const chunks = lines.map((line) => atob(line));
  const bytes = new Uint8Array(chunks.reduce((total, chunk) => total + chunk.length, 0));
  let at = 0;

  for (const chunk of chunks) {
    for (let i = 0; i < chunk.length; i++) {
      bytes[at++] = chunk.charCodeAt(i);
    }
  }

  return bytes.buffer;
};

export const fetchModel = async (url: string): Promise<ArrayBuffer> => {
  const response = await fetch(TEXT ? `${url}.json` : url);

  if (!response.ok) throw new Error(`모델을 불러오지 못했습니다 (${response.status}).`);

  return TEXT ? fromText((await response.json()) as string[]) : response.arrayBuffer();
};
