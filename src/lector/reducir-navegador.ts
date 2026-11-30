// Browser half of reducir.ts: decodes with createImageBitmap and re-encodes with a canvas. Not unit-tested in Node (no canvas
// there); the logic that decides sizes and limits is in reducir.ts and is. Phone photos come out upright because
// createImageBitmap applies the EXIF orientation by default and a canvas export carries no EXIF.
import type { Decodificador } from "./reducir";

export const decodificarEnNavegador: Decodificador = async (bytes, tipo) => {
  const imagen = await createImageBitmap(new Blob([bytes as BlobPart], { type: tipo }));
  return {
    ancho: imagen.width,
    alto: imagen.height,
    async exportar(ancho, alto, calidad) {
      const lienzo = document.createElement("canvas");
      lienzo.width = ancho;
      lienzo.height = alto;
      const ctx = lienzo.getContext("2d");
      if (!ctx) throw new Error("2D canvas not available");
      // JPEG has no transparency: a transparent PNG would turn black without this white background.
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, ancho, alto);
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(imagen, 0, 0, ancho, alto);
      const blob = await new Promise<Blob | null>((resolver) => lienzo.toBlob(resolver, "image/jpeg", calidad));
      lienzo.width = 0;
      lienzo.height = 0;
      if (!blob) throw new Error("The canvas could not encode the image");
      return new Uint8Array(await blob.arrayBuffer());
    },
    liberar: () => imagen.close(),
  };
};
