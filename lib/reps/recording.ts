import { MAX_CLIP_BYTES } from '@/lib/clip';

const CLIP_HEIGHT = 320;
const CLIP_PICTURES_PER_SECOND = 10;
const CLIP_BITS_PER_SECOND = 250_000;
/** Stops the clip in time to stay under the limit. */
const CLIP_ROOM = 0.85 * MAX_CLIP_BYTES;
const STRIP_PICTURES = 6;
const CLIP_TYPES = ['video/mp4;codecs=avc1.42E01E', 'video/mp4', 'video/webm;codecs=vp8', 'video/webm'];

function newCanvas(video: HTMLVideoElement, height: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.height = height;
  // Video encoders want even numbers.
  canvas.width = 2 * Math.round((height * video.videoWidth) / video.videoHeight / 2);
  return canvas;
}

function stamp(canvas: HTMLCanvasElement, text: string): void {
  const context = canvas.getContext('2d') as CanvasRenderingContext2D;
  const size = Math.round(canvas.height / 8);
  context.font = `800 ${size}px system-ui, sans-serif`;
  context.fillStyle = '#231F20';
  context.fillRect(0, canvas.height - size * 1.4, context.measureText(text).width + size, size * 1.4);
  context.fillStyle = '#F6D86B';
  context.fillText(text, size / 2, canvas.height - size * 0.35);
}

export interface Recording {
  /** Up to six pictures, each taken at the turning point of a repetition. */
  pictures: Blob | null;
  clip: Blob | null;
  /** True if the set was longer than the clip can be. */
  clipCut: boolean;
}

/**
 * Keeps a small clip and a few pictures of the set in the memory of this device.
 * Nothing is sent from here. The owner looks at them first and then decides.
 */
export class SetRecorder {
  private readonly turning: { reps: number; canvas: HTMLCanvasElement }[] = [];
  private pending: HTMLCanvasElement | null = null;
  private readonly chunks: Blob[] = [];
  private readonly canvas: HTMLCanvasElement;
  private readonly recorder: MediaRecorder | null = null;
  private readonly timer: ReturnType<typeof setInterval>;
  private bytes = 0;
  private cut = false;
  private reps = 0;

  constructor(private readonly video: HTMLVideoElement) {
    this.canvas = newCanvas(video, CLIP_HEIGHT);
    this.draw();
    this.timer = setInterval(() => this.draw(), 1000 / CLIP_PICTURES_PER_SECOND);

    const type = typeof MediaRecorder === 'undefined' ? undefined : CLIP_TYPES.find((t) => MediaRecorder.isTypeSupported(t));
    if (!type || !this.canvas.captureStream) return;
    try {
      this.recorder = new MediaRecorder(this.canvas.captureStream(CLIP_PICTURES_PER_SECOND), {
        mimeType: type,
        videoBitsPerSecond: CLIP_BITS_PER_SECOND,
      });
      this.recorder.ondataavailable = ({ data }) => {
        this.chunks.push(data);
        this.bytes += data.size;
        if (this.bytes > CLIP_ROOM && this.recorder?.state === 'recording') {
          this.cut = true;
          this.recorder.stop();
        }
      };
      this.recorder.start(1000);
    } catch {
      this.recorder = null; // Then there are only pictures.
    }
  }

  private draw(): void {
    this.canvas.getContext('2d')?.drawImage(this.video, 0, 0, this.canvas.width, this.canvas.height);
    stamp(this.canvas, String(this.reps));
  }

  /** The deepest or highest point of a repetition. It is only kept if the repetition counts. */
  turningPoint(): void {
    this.pending = newCanvas(this.video, CLIP_HEIGHT);
    this.pending.getContext('2d')?.drawImage(this.video, 0, 0, this.pending.width, this.pending.height);
  }

  counted(reps: number): void {
    this.reps = reps;
    // A pull-up can count just before the highest point.
    if (!this.pending) this.turningPoint();
    if (!this.pending) return;
    stamp(this.pending, String(reps));
    this.turning.push({ reps, canvas: this.pending });
    this.pending = null;
    // Keeps the first and the last, and spreads the others over the set.
    if (this.turning.length > 4 * STRIP_PICTURES) {
      const thinner = this.turning.filter((_, i) => i % 2 === 0 || i === this.turning.length - 1);
      this.turning.splice(0, this.turning.length, ...thinner);
    }
  }

  async finish(): Promise<Recording> {
    clearInterval(this.timer);
    const { recorder } = this;
    if (recorder?.state === 'recording') {
      await new Promise<void>((resolve) => {
        recorder.onstop = () => resolve();
        recorder.stop();
      });
    }
    // The part after ";" names the codec, and servers do not expect it.
    const clip = this.bytes > 0 && recorder ? new Blob(this.chunks, { type: recorder.mimeType.split(';')[0] }) : null;
    return { pictures: await this.strip(), clip: clip && clip.size <= MAX_CLIP_BYTES ? clip : null, clipCut: this.cut };
  }

  private strip(): Promise<Blob | null> {
    const all = this.turning;
    if (all.length === 0) return Promise.resolve(null);
    const count = Math.min(STRIP_PICTURES, all.length);
    const chosen = Array.from({ length: count }, (_, i) => all[count === 1 ? 0 : Math.round((i * (all.length - 1)) / (count - 1))]);
    const columns = Math.min(3, count);
    const { width, height } = chosen[0].canvas;
    const sheet = document.createElement('canvas');
    sheet.width = columns * width;
    sheet.height = Math.ceil(count / columns) * height;
    const context = sheet.getContext('2d') as CanvasRenderingContext2D;
    context.fillStyle = '#231F20';
    context.fillRect(0, 0, sheet.width, sheet.height);
    chosen.forEach(({ canvas }, i) => context.drawImage(canvas, (i % columns) * width, Math.floor(i / columns) * height));
    return new Promise((resolve) => sheet.toBlob(resolve, 'image/jpeg', 0.8));
  }
}
