import TinySDF from './tiny-sdf-2.1.0.mjs';

const fonts = new Map();
self.onmessage = ({ data: { id, stack, options, codes } }) => {
  try {
    let sdf = fonts.get(stack);
    if (!sdf) {
      sdf = new TinySDF(options);
      sdf.ctx.font = options.font;
      fonts.set(stack, sdf);
    }
    const glyphs = codes.map((code) => [code, sdf.draw(String.fromCodePoint(code))]);
    self.postMessage({ id, glyphs }, glyphs.map(([, glyph]) => glyph.data.buffer));
  } catch (error) {
    self.postMessage({ id, error: error.message });
  }
};
