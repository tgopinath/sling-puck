export interface Textures {
  oak: HTMLImageElement;
  walnut: HTMLImageElement;
  table: HTMLImageElement;
}

function load(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve) => {
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => resolve(img);
    // A missing texture must never block the game: fall back to a 1×1 image.
    img.onerror = () => {
      const c = document.createElement('canvas');
      c.width = c.height = 1;
      const fallback = new Image();
      fallback.src = c.toDataURL();
      fallback.onload = () => resolve(fallback);
    };
    img.src = src;
  });
}

export async function loadTextures(onProgress?: (p: number) => void): Promise<Textures> {
  const base = import.meta.env.BASE_URL + 'assets/textures/';
  const names = ['oak', 'walnut', 'table'] as const;
  let done = 0;
  const imgs = await Promise.all(
    names.map((n) =>
      load(base + n + '.jpg').then((img) => {
        done++;
        onProgress?.(done / names.length);
        return img;
      }),
    ),
  );
  return { oak: imgs[0], walnut: imgs[1], table: imgs[2] };
}
