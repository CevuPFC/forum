// Smanjuje sliku za četove: najviše 1024 px, WebP (JPEG tamo gde pregledač ne ume da napravi WebP), oko 100 KB.
// Slika se čuva kao tekst "data:image/...;base64,..." u samoj poruci, pa se briše zajedno sa porukom.
export const IMG_MAX_CHARS = 200000; // isto ograničenje kao u firestore.rules
const TARGET = 150000;

export async function shrinkImage(file) {
  if (!file || !/^image\//.test(file.type)) throw new Error("Izaberi sliku.");
  let bmp;
  try { bmp = await createImageBitmap(file, { imageOrientation: "from-image" }); }
  catch (_) {
    try { bmp = await createImageBitmap(file); } catch (e) { throw new Error("Ova slika ne može da se otvori."); }
  }
  let scale = Math.min(1, 1024 / Math.max(bmp.width, bmp.height));
  for (let step = 0; step < 6; step++) {
    const w = Math.max(1, Math.round(bmp.width * scale));
    const h = Math.max(1, Math.round(bmp.height * scale));
    const c = document.createElement("canvas");
    c.width = w; c.height = h;
    const g = c.getContext("2d");
    g.fillStyle = "#fff"; // providne slike ne smeju da ispadnu crne u JPEG-u
    g.fillRect(0, 0, w, h);
    g.drawImage(bmp, 0, 0, w, h);
    for (const q of [0.8, 0.65, 0.5]) {
      let url = c.toDataURL("image/webp", q);
      if (!url.startsWith("data:image/webp")) url = c.toDataURL("image/jpeg", q);
      if (url.length <= TARGET) return url;
    }
    scale *= 0.75;
  }
  throw new Error("Slika je prevelika, probaj drugu.");
}
