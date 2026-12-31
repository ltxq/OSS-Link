package dev.osslink.remote;

import android.app.Activity;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.graphics.Point;
import android.hardware.display.DisplayManager;
import android.hardware.display.VirtualDisplay;
import android.media.MediaCodec;
import android.media.MediaCodecInfo;
import android.media.MediaFormat;
import android.media.projection.MediaProjection;
import android.media.projection.MediaProjectionManager;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.HandlerThread;
import android.os.IBinder;
import android.os.Looper;
import android.os.PowerManager;
import android.util.Log;
import android.view.Display;
import android.view.Surface;
import java.nio.ByteBuffer;

/**
 * Films this phone's screen for the phone in the game, for as long as its owner allows. Android asks each time, and a
 * notification with a button to stop stays there meanwhile. Nothing is kept: each picture goes to the page, and from there
 * over the encrypted line to the paired game.
 */
public final class ShareService extends Service {
   private static final String TAG = "osslink";
   private static final String CHANNEL = "share";
   private static final String STOP = "stop";
   private static final String CODE = "code";
   private static final String DATA = "data";
   /** The longer side of the pictures. */
   private static final int LONG = 1280;
   private static final int MOST_BITS = 8_000_000;
   private static final int LEAST_BITS = 500_000;

   /** Where the pictures go; its methods are called from any thread. */
   interface Sink {
      /** VP8 as it comes: what the browser of the game can always read. */
      void picture(byte[] data, boolean key, long ms);

      void sharing(boolean on);

      /** A text field on this phone was opened or left. */
      void typing(boolean on);
   }

   static volatile Sink sink;
   private static volatile ShareService now;

   private final Handler main = new Handler(Looper.getMainLooper());
   private HandlerThread thread;
   private Handler worker;
   private MediaProjection projection;
   private VirtualDisplay display;
   private DisplayManager displays;
   private PowerManager.WakeLock light;
   private MediaCodec codec;
   private Surface surface;
   private int width;
   private int height;
   private volatile int bits = 4_000_000;
   private boolean watched = true;

   static boolean on() {
      return now != null;
   }

   /** With the owner's answer to Android's question. */
   static void start(Context c, int code, Intent data) {
      c.startForegroundService(new Intent(c, ShareService.class).putExtra(CODE, code).putExtra(DATA, data));
   }

   static void stop() {
      ShareService s = now;
      if (s != null) {
         s.main.post(s::stopSelf);
      }
   }

   /** The next picture has to be a whole one: some before it were left out. */
   static void whole() {
      ShareService s = now;
      if (s != null) {
         s.on(() -> s.ask(MediaCodec.PARAMETER_KEY_REQUEST_SYNC_FRAME, 0));
      }
   }

   static void bits(int n) {
      ShareService s = now;
      if (s != null) {
         s.bits = Math.max(LEAST_BITS, Math.min(MOST_BITS, n));
         s.on(() -> s.ask(MediaCodec.PARAMETER_KEY_VIDEO_BITRATE, s.bits));
      }
   }

   /** Whether anybody looks at it in the game: if not, nothing is filmed. */
   static void watched(boolean on) {
      ShareService s = now;
      if (s != null) {
         s.on(() -> {
            if (s.watched != on) {
               s.watched = on;
               if (s.display != null) {
                  s.display.setSurface(on ? s.surface : null);
                  s.ask(MediaCodec.PARAMETER_KEY_REQUEST_SYNC_FRAME, 0);
               }
            }
         });
      }
   }

   private void on(Runnable what) {
      Handler h = this.worker;
      if (h != null) {
         h.post(what);
      }
   }

   private void ask(String what, int value) {
      if (this.codec != null) {
         try {
            Bundle b = new Bundle();
            b.putInt(what, value);
            this.codec.setParameters(b);
         } catch (IllegalStateException e) {
            Log.w(TAG, "encoder", e);
         }
      }
   }

   @Override
   public IBinder onBind(Intent intent) {
      return null;
   }

   @Override
   @SuppressWarnings("deprecation")
   public int onStartCommand(Intent intent, int flags, int id) {
      if (intent == null || STOP.equals(intent.getAction())) {
         this.stopSelf();
         return START_NOT_STICKY;
      } else if (this.projection != null) {
         return START_NOT_STICKY;
      }

      // Android wants the notification first, and only then gives the screen.
      this.sign();
      Intent data = intent.getParcelableExtra(DATA);
      MediaProjectionManager m = this.getSystemService(MediaProjectionManager.class);
      try {
         this.projection = data == null ? null : m.getMediaProjection(intent.getIntExtra(CODE, Activity.RESULT_CANCELED), data);
      } catch (RuntimeException e) {
         Log.w(TAG, "screen", e);
      }

      if (this.projection == null) {
         this.stopSelf();
         return START_NOT_STICKY;
      }

      now = this;
      this.projection.registerCallback(new MediaProjection.Callback() {
         @Override
         public void onStop() {
            ShareService.this.stopSelf();
         }
      }, this.main);
      this.thread = new HandlerThread("osslink-screen");
      this.thread.start();
      this.worker = new Handler(this.thread.getLooper());
      // A phone that locks itself shows nothing any more.
      this.light = this.getSystemService(PowerManager.class).newWakeLock(PowerManager.SCREEN_DIM_WAKE_LOCK, "osslink:share");
      this.light.acquire(6L * 60 * 60 * 1000);
      this.displays = this.getSystemService(DisplayManager.class);
      this.displays.registerDisplayListener(this.turned, this.worker);
      this.worker.post(this::film);
      Sink s = sink;
      if (s != null) {
         s.sharing(true);
      }

      return START_NOT_STICKY;
   }

   private void sign() {
      NotificationManager n = this.getSystemService(NotificationManager.class);
      n.createNotificationChannel(new NotificationChannel(CHANNEL, this.getString(R.string.share_title), NotificationManager.IMPORTANCE_LOW));
      PendingIntent open = PendingIntent.getActivity(this, 0, new Intent(this, MainActivity.class), PendingIntent.FLAG_IMMUTABLE);
      PendingIntent stop = PendingIntent.getService(this, 1, new Intent(this, ShareService.class).setAction(STOP), PendingIntent.FLAG_IMMUTABLE);
      Notification sign = new Notification.Builder(this, CHANNEL).setSmallIcon(R.drawable.share).setContentTitle(this.getString(R.string.share_title)).setContentText(this.getString(R.string.share_text))
         .setContentIntent(open).setOngoing(true).addAction(new Notification.Action.Builder(null, this.getString(R.string.share_stop), stop).build()).build();
      if (Build.VERSION.SDK_INT >= 29) {
         this.startForeground(1, sign, ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PROJECTION);
      } else {
         this.startForeground(1, sign);
      }
   }

   // ------------------------------------------------------------ the pictures, on their own thread

   private final DisplayManager.DisplayListener turned = new DisplayManager.DisplayListener() {
      @Override
      public void onDisplayAdded(int id) {
      }

      @Override
      public void onDisplayRemoved(int id) {
      }

      @Override
      public void onDisplayChanged(int id) {
         if (id == Display.DEFAULT_DISPLAY && ShareService.this.codec != null) {
            Point p = ShareService.this.size();
            if (p.x != ShareService.this.width || p.y != ShareService.this.height) {
               ShareService.this.film();
            }
         }
      }
   };

   /**
    * Of the pictures: like the screen as it is held now. Encoders want sides that can be divided by 16, so the longer one is
    * chosen for which the shorter one comes out best: else there would be a black rim.
    */
   private Point size() {
      Point p = screen(this);
      double shape = (double)Math.min(p.x, p.y) / Math.max(p.x, p.y);
      int best = LONG;
      double off = Double.MAX_VALUE;
      for (int l = LONG; l >= LONG - 160; l -= 16) {
         double by = Math.abs(l * shape - near(l * shape));
         if (by < off - 0.5) {
            best = l;
            off = by;
         }
      }

      int small = near(best * shape);
      return p.x > p.y ? new Point(best, small) : new Point(small, best);
   }

   private static int near(double n) {
      return Math.max(64, (int)Math.round(n / 16.0) * 16);
   }

   /** The whole screen in its own pixels, as it is held now. */
   @SuppressWarnings("deprecation")
   static Point screen(Context c) {
      Point p = new Point();
      c.getSystemService(DisplayManager.class).getDisplay(Display.DEFAULT_DISPLAY).getRealSize(p);
      return p;
   }

   /** Begins, or begins anew because the phone was turned. */
   private void film() {
      if (this.projection == null) {
         return;
      }

      MediaCodec old = this.codec;
      Surface oldSurface = this.surface;
      this.codec = null;
      Point p = this.size();
      this.width = p.x;
      this.height = p.y;
      try {
         MediaCodec c = this.encoder(true);
         if (c == null) {
            c = this.encoder(false);
         }

         if (c == null) {
            throw new IllegalStateException("no encoder");
         }

         this.codec = c;
         c.start();
         int dpi = this.getResources().getConfiguration().densityDpi;
         if (this.display == null) {
            this.display = this.projection.createVirtualDisplay("osslink", p.x, p.y, dpi, DisplayManager.VIRTUAL_DISPLAY_FLAG_AUTO_MIRROR, this.watched ? this.surface : null, null, this.worker);
         } else {
            this.display.setSurface(null);
            this.display.resize(p.x, p.y, dpi);
            this.display.setSurface(this.watched ? this.surface : null);
         }
      } catch (Exception e) {
         Log.w(TAG, "screen", e);
         this.main.post(this::stopSelf);
      } finally {
         end(old, oldSurface);
      }
   }

   /** {@code quick}: with all the wishes for speed. Not every phone takes them. */
   private MediaCodec encoder(boolean quick) {
      MediaCodec c = null;
      try {
         c = MediaCodec.createEncoderByType(MediaFormat.MIMETYPE_VIDEO_VP8);
         MediaFormat f = MediaFormat.createVideoFormat(MediaFormat.MIMETYPE_VIDEO_VP8, this.width, this.height);
         f.setInteger(MediaFormat.KEY_COLOR_FORMAT, MediaCodecInfo.CodecCapabilities.COLOR_FormatSurface);
         f.setInteger(MediaFormat.KEY_BIT_RATE, this.bits);
         f.setInteger(MediaFormat.KEY_FRAME_RATE, 60);
         f.setInteger(MediaFormat.KEY_I_FRAME_INTERVAL, 10);
         // Of a screen that stands still the picture gets sharp, and the last one is never kept back.
         f.setLong(MediaFormat.KEY_REPEAT_PREVIOUS_FRAME_AFTER, 100_000L);
         if (quick) {
            f.setInteger(MediaFormat.KEY_PRIORITY, 0);
            f.setInteger(MediaFormat.KEY_LATENCY, 1);
            f.setInteger(MediaFormat.KEY_BITRATE_MODE, MediaCodecInfo.EncoderCapabilities.BITRATE_MODE_CBR);
            // A screen may show 120 pictures a second: half of them are enough.
            f.setFloat("max-fps-to-encoder", 60.0F);
         }

         c.setCallback(new Pictures(), this.worker);
         c.configure(f, null, null, MediaCodec.CONFIGURE_FLAG_ENCODE);
         this.surface = c.createInputSurface();
         return c;
      } catch (Exception e) {
         Log.w(TAG, "encoder, quick " + quick, e);
         if (c != null) {
            c.release();
         }

         return null;
      }
   }

   private static void end(MediaCodec c, Surface s) {
      if (c != null) {
         try {
            c.stop();
         } catch (IllegalStateException e) {
            // It had stopped by itself.
         }

         c.release();
      }

      if (s != null) {
         s.release();
      }
   }

   private final class Pictures extends MediaCodec.Callback {
      @Override
      public void onInputBufferAvailable(MediaCodec c, int i) {
      }

      @Override
      public void onOutputBufferAvailable(MediaCodec c, int i, MediaCodec.BufferInfo info) {
         if (c != ShareService.this.codec) {
            return;
         }

         try {
            ByteBuffer b = c.getOutputBuffer(i);
            if (b != null && info.size > 0) {
               b.position(info.offset);
               b.limit(info.offset + info.size);
               if ((info.flags & MediaCodec.BUFFER_FLAG_CODEC_CONFIG) == 0) {
                  byte[] all = new byte[info.size];
                  b.get(all);
                  Sink s = sink;
                  if (s != null) {
                     s.picture(all, (info.flags & MediaCodec.BUFFER_FLAG_KEY_FRAME) != 0, info.presentationTimeUs / 1000L);
                  }
               }
            }

            c.releaseOutputBuffer(i, false);
         } catch (IllegalStateException e) {
            Log.w(TAG, "picture", e);
         }
      }

      @Override
      public void onError(MediaCodec c, MediaCodec.CodecException e) {
         Log.w(TAG, "encoder", e);
         if (c == ShareService.this.codec) {
            ShareService.this.main.post(ShareService.this::stopSelf);
         }
      }

      @Override
      public void onOutputFormatChanged(MediaCodec c, MediaFormat f) {
      }
   }

   @Override
   public void onDestroy() {
      boolean was = now == this;
      if (was) {
         now = null;
      }

      if (this.displays != null) {
         this.displays.unregisterDisplayListener(this.turned);
      }

      if (this.worker != null) {
         this.worker.post(() -> {
            MediaCodec c = this.codec;
            this.codec = null;
            if (this.display != null) {
               this.display.release();
            }

            if (this.projection != null) {
               this.projection.stop();
               this.projection = null;
            }

            end(c, this.surface);
            this.thread.quitSafely();
         });
      }

      if (this.light != null && this.light.isHeld()) {
         this.light.release();
      }

      Sink s = sink;
      if (was && s != null) {
         s.sharing(false);
      }

      super.onDestroy();
   }
}
