import { BinWriter, writeBlock } from "@/lib/gll/parse";

function emptyBuffer(w: BinWriter) {
  writeBlock(w, () => {
    w.i16(0);
    w.i16(0);
    w.i32(0);
  });
}

function legacySpectrum(w: BinWriter, levels: number[]) {
  writeBlock(w, () => {
    w.i16(0);
    w.i16(0);
    w.i32(1);
    w.f64(1000);
    w.i32(levels.length);
    w.i32(0);
    w.i32(levels.length);
    for (const level of levels) w.i16(Math.round(level * 100));
    w.i32(levels.length);
    for (let i = 0; i < levels.length; i++) w.i16(0);
    w.f64(0);
  });
}

/** Synthetic EGLL whose balloon, reference and taps are known, used to prove the decoder. */
export function buildValidationFixture(): ArrayBuffer {
  const w = new BinWriter();
  w.raw("EGLL");
  w.i32(0);
  w.str("EASE_GLL");
  w.i16(6);
  w.i16(0);
  w.u8(0);
  w.u8(0);
  w.u8(0);
  w.u8(0x37);
  w.i32(32);
  for (let i = 0; i < 32; i++) w.u8(0);

  writeBlock(w, () => {
    w.i16(0);
    w.i16(0);
    w.str("Fixture Horn 10");
    w.f64(6);
    w.str("fix-horn");
    w.i32(2);
    w.str("Sphere Desk Fixture");
    w.str("Decoder validation loudspeaker");
    w.str("");
    w.str("");
    w.str("");
    w.str("");
    w.i32(0);

    writeBlock(w, () => {
      w.i16(0);
      w.i16(3);
      w.i32(0);
      w.i32(0);
      w.i32(0);
      emptyBuffer(w);
      emptyBuffer(w);
      emptyBuffer(w);
      emptyBuffer(w);
      writeBlock(w, () => {
        w.i16(0);
        w.i16(0);
        w.i32(1);
        writeBlock(w, () => {
          w.i16(0);
          w.i16(0);
          w.str("src1");
          writeBlock(w, () => {
            w.i16(0);
            w.i16(2);
            w.str("Full range");
            w.str("Sphere Desk Fixture");
            w.str("Synthetic source with front, side and rear samples.");
            w.f64(80);
            w.f64(16000);
            w.i32(1);
            writeBlock(w, () => {
              w.i16(0);
              w.i16(0);
              w.i32(1);
              writeBlock(w, () => {
                w.i16(0);
                w.i16(0);
                w.i32(4);
                w.i32(0);
                w.f64(90);
                w.f64(90);
              });
              // Response order matches the 90° full-sphere index map (6 points).
              const responses = [
                [0, 0, 0, 0],
                [-8, -10, -14, -18],
                [-16, -18, -22, -26],
                [-4, -6, -10, -14],
                [-9, -12, -16, -20],
                [-5, -7, -11, -15],
              ];
              w.i32(responses.length);
              for (const levels of responses) legacySpectrum(w, levels);
            });
            w.i32(0);
            w.f64(94);
            legacySpectrum(w, [96, 97, 95, 92]);
            w.i32(0);
            w.f64(8);
            legacySpectrum(w, [0, 0, 0, 0]);
            writeBlock(w, () => {
              w.i16(0);
              w.i16(0);
              w.f64(20);
            });
            w.f64(2.828);
            w.f64(1);
            w.f64(0);
          });
        });
      });
      emptyBuffer(w);
      emptyBuffer(w);
      emptyBuffer(w);
      emptyBuffer(w);
      emptyBuffer(w);
      emptyBuffer(w);
      writeBlock(w, () => {
        w.i16(0);
        w.i16(0);
        w.i32(1);
        writeBlock(w, () => {
          w.i16(0);
          w.i16(0);
          w.str("100 V");
          w.str("tx100");
          w.f64(10);
          w.f64(100);
          w.f64(8);
          writeBlock(w, () => {
            w.i16(0);
            w.i16(0);
            w.i32(3);
            for (const [name, ratio] of [
              ["10 W", 1],
              ["5 W", 0.5],
              ["2.5 W", 0.25],
            ] as const) {
              writeBlock(w, () => {
                w.i16(0);
                w.i16(0);
                w.str(name);
                w.str(name);
                w.f64(ratio);
              });
            }
          });
        });
      });
    });
  });
  return w.toArrayBuffer();
}
