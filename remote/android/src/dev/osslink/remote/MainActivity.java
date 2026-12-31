package dev.osslink.remote;

import android.Manifest;
import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.graphics.Insets;
import android.media.AudioDeviceInfo;
import android.media.AudioManager;
import android.media.projection.MediaProjectionConfig;
import android.media.projection.MediaProjectionManager;
import android.net.wifi.WifiManager;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.VibrationEffect;
import android.os.Vibrator;
import android.provider.Settings;
import android.util.Base64;
import android.view.Display;
import android.view.View;
import android.view.WindowInsets;
import android.view.WindowManager;
import android.view.inputmethod.InputMethodManager;
import android.webkit.JavascriptInterface;
import android.webkit.PermissionRequest;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import java.io.IOException;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicInteger;

/** Shows the page in assets (remote/web) and gives it what a page can't do by itself. */
public final class MainActivity extends Activity {
   /** The page needs an address that counts as secure to use the camera. Nothing is ever fetched from there. */
   private static final String HOME = "https://app.osslink.invalid/";
   private static final int ASKED = 1;
   private WebView web;
   private PermissionRequest wanted;
   private boolean asking;
   private WifiManager.WifiLock awake;
   /** Microphone and camera are asked for at once in a video call, but Android asks the player one thing at a time. */
   private final ArrayDeque<PermissionRequest> next = new ArrayDeque<>();

   @Override
   protected void onCreate(Bundle state) {
      super.onCreate(state);
      this.web = new WebView(this);
      this.web.setBackgroundColor(0xFF000000);
      WebSettings s = this.web.getSettings();
      s.setJavaScriptEnabled(true);
      s.setDomStorageEnabled(true);
      s.setMediaPlaybackRequiresUserGesture(false);
      s.setAllowFileAccess(false);
      s.setAllowContentAccess(false);
      this.web.setWebViewClient(new WebViewClient() {
         @Override
         public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest r) {
            return r.getUrl().toString().startsWith(HOME) ? MainActivity.this.asset(r.getUrl().getPath()) : null;
         }

         @Override
         public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest r) {
            // This window is for our page only.
            return !r.getUrl().toString().startsWith(HOME);
         }
      });
      this.web.setWebChromeClient(new WebChromeClient() {
         @Override
         public void onPermissionRequest(PermissionRequest r) {
            MainActivity.this.runOnUiThread(() -> MainActivity.this.ask(r));
         }
      });
      this.web.addJavascriptInterface(new Native(), "Native");
      FrameLayout around = new FrameLayout(this);
      around.setBackgroundColor(0xFF000000);
      around.addView(this.web);
      if (Build.VERSION.SDK_INT >= 35) {
         // From here on Android puts a window under its bars and the camera hole too.
         around.setOnApplyWindowInsetsListener((v, all) -> {
            Insets i = all.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout());
            v.setPadding(i.left, i.top, i.right, i.bottom);
            return WindowInsets.CONSUMED;
         });
      }

      this.setContentView(around);
      // While the screen is shared this page works on although nobody sees it.
      this.web.setRendererPriorityPolicy(WebView.RENDERER_PRIORITY_IMPORTANT, false);
      ShareService.sink = this.sink;
      this.fast();
      if (Build.VERSION.SDK_INT >= 33) {
         this.getOnBackInvokedDispatcher().registerOnBackInvokedCallback(0, this::back);
      }

      this.web.loadUrl(HOME + "index.html");
   }

   /** As many pictures a second as this screen can show: without asking, many phones keep an app at 60. */
   @SuppressWarnings("deprecation")
   private void fast() {
      Display d = this.getWindowManager().getDefaultDisplay();
      Display.Mode is = d.getMode();
      Display.Mode best = is;
      for (Display.Mode m : d.getSupportedModes()) {
         if (m.getPhysicalWidth() == is.getPhysicalWidth() && m.getPhysicalHeight() == is.getPhysicalHeight() && m.getRefreshRate() > best.getRefreshRate()
            && m.getRefreshRate() < 125.0F) {
            best = m;
         }
      }

      WindowManager.LayoutParams p = this.getWindow().getAttributes();
      p.preferredDisplayModeId = best.getModeId();
      p.preferredRefreshRate = best.getRefreshRate();
      this.getWindow().setAttributes(p);
      if (Build.VERSION.SDK_INT >= 35) {
         this.web.setRequestedFrameRate(best.getRefreshRate());
      }
   }

   private WebResourceResponse asset(String path) {
      String name = path == null || path.length() < 2 ? "index.html" : path.substring(1);
      String type = name.endsWith(".html") ? "text/html" : name.endsWith(".css") ? "text/css" : name.endsWith(".js") ? "text/javascript" : "text/plain";
      try {
         return new WebResourceResponse(type, "utf-8", this.getAssets().open(name));
      } catch (IOException e) {
         return new WebResourceResponse("text/plain", "utf-8", 404, "Not here", null, new java.io.ByteArrayInputStream(new byte[0]));
      }
   }

   // ------------------------------------------------------------ camera and microphone

   private void ask(PermissionRequest r) {
      if (!r.getOrigin().toString().startsWith(HOME.substring(0, HOME.length() - 1))) {
         r.deny();
         return;
      }

      List<String> missing = new ArrayList<>();
      for (String what : r.getResources()) {
         String p = permission(what);
         if (p != null && this.checkSelfPermission(p) != PackageManager.PERMISSION_GRANTED) {
            missing.add(p);
         }
      }

      if (missing.isEmpty()) {
         this.grant(r);
      } else {
         if (this.asking) {
            this.next.add(r);
            return;
         }

         this.wanted = r;
         this.asking = true;
         this.requestPermissions(missing.toArray(new String[0]), ASKED);
      }
   }

   private static String permission(String resource) {
      return PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(resource) ? Manifest.permission.CAMERA
         : PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(resource) ? Manifest.permission.RECORD_AUDIO : null;
   }

   private void grant(PermissionRequest r) {
      List<String> ok = new ArrayList<>();
      for (String what : r.getResources()) {
         String p = permission(what);
         if (p != null && this.checkSelfPermission(p) == PackageManager.PERMISSION_GRANTED) {
            ok.add(what);
         }
      }

      if (ok.isEmpty()) {
         r.deny();
      } else {
         r.grant(ok.toArray(new String[0]));
      }
   }

   @Override
   public void onRequestPermissionsResult(int code, String[] names, int[] results) {
      PermissionRequest r = this.wanted;
      this.wanted = null;
      this.asking = false;
      if (code == ASKED && r != null) {
         this.grant(r);
      } else if (code == TOLD) {
         this.share();
      }

      while (!this.asking && !this.next.isEmpty()) {
         this.ask(this.next.poll());
      }
   }

   /** A call begins: Android's question comes now, both in one, and not when the other side has answered already. */
   private void prepare(boolean video) {
      List<String> missing = new ArrayList<>();
      if (this.checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
         missing.add(Manifest.permission.RECORD_AUDIO);
      }

      if (video && this.checkSelfPermission(Manifest.permission.CAMERA) != PackageManager.PERMISSION_GRANTED) {
         missing.add(Manifest.permission.CAMERA);
      }

      if (!missing.isEmpty() && !this.asking) {
         this.asking = true;
         this.requestPermissions(missing.toArray(new String[0]), ASKED);
      }
   }

   /** Between two pictures the Wi-Fi would doze off, and the next one had to wait for it. */
   @SuppressWarnings("deprecation")
   private void wifi(boolean on) {
      if (this.awake == null) {
         WifiManager w = (WifiManager)this.getApplicationContext().getSystemService(Context.WIFI_SERVICE);
         if (w == null) {
            return;
         }

         this.awake = w.createWifiLock(Build.VERSION.SDK_INT >= 29 ? WifiManager.WIFI_MODE_FULL_LOW_LATENCY : WifiManager.WIFI_MODE_FULL_HIGH_PERF, "osslink");
         this.awake.setReferenceCounted(false);
      }

      if (on) {
         this.awake.acquire();
      } else if (this.awake.isHeld()) {
         this.awake.release();
      }
   }

   // ------------------------------------------------------------ this phone's screen, in the game

   private static final int SHARED = 2;
   private static final int TOLD = 3;
   /** Pictures on their way into the page: if there are more, it does not keep up. */
   private static final int MOST = 6;
   private final Handler main = new Handler(android.os.Looper.getMainLooper());
   private final AtomicInteger under = new AtomicInteger();
   private final AtomicBoolean lost = new AtomicBoolean();
   private final Runnable tick = this::tick;
   private final ShareService.Sink sink = new ShareService.Sink() {
      @Override
      public void picture(byte[] data, boolean key, long ms) {
         MainActivity.this.picture(data, key, ms);
      }

      @Override
      public void sharing(boolean on) {
         MainActivity.this.runOnUiThread(() -> MainActivity.this.sharing(on));
      }

      @Override
      public void typing(boolean on) {
         MainActivity.this.runOnUiThread(() -> {
            if (!MainActivity.this.isDestroyed() && ShareService.on()) {
               MainActivity.this.web.evaluateJavascript("ossShare.typing(" + on + ")", null);
            }
         });
      }
   };

   private void picture(byte[] data, boolean key, long ms) {
      if (key) {
         this.lost.set(false);
      } else if (this.lost.get()) {
         return;
      }

      if (this.under.get() >= MOST) {
         // Each one builds on the one before: from here on only a whole one helps.
         this.lost.set(true);
         ShareService.whole();
         return;
      }

      this.under.incrementAndGet();
      String js = "ossShare.picture('" + Base64.encodeToString(data, Base64.NO_WRAP) + "'," + key + "," + ms + ")";
      this.runOnUiThread(() -> {
         if (this.isDestroyed()) {
            this.under.decrementAndGet();
         } else {
            this.web.evaluateJavascript(js, x -> this.under.decrementAndGet());
         }
      });
   }

   private void sharing(boolean on) {
      if (this.isDestroyed()) {
         return;
      }

      this.under.set(0);
      this.lost.set(false);
      this.web.evaluateJavascript("window.ossShare&&ossShare.state(" + on + "," + HandService.on() + ")", null);
      this.main.removeCallbacks(this.tick);
      if (on) {
         this.main.postDelayed(this.tick, 3000L);
      }
   }

   /** The clocks of a page that nobody sees run slowly; the line must not be taken for dead. */
   private void tick() {
      if (ShareService.on() && !this.isDestroyed()) {
         this.web.evaluateJavascript("ossShare.tick()", null);
         this.main.postDelayed(this.tick, 3000L);
      }
   }

   private void share() {
      if (ShareService.on()) {
         return;
      }

      if (Build.VERSION.SDK_INT >= 33 && !this.asking && this.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
         && !this.getPreferences(MODE_PRIVATE).getBoolean("told", false)) {
         // For the sign with the button to stop. Without it Android still shows a sign of its own.
         this.getPreferences(MODE_PRIVATE).edit().putBoolean("told", true).apply();
         this.asking = true;
         this.requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS}, TOLD);
         return;
      }

      MediaProjectionManager m = this.getSystemService(MediaProjectionManager.class);
      // All of the screen: with a single app the finger would touch somewhere else.
      this.startActivityForResult(Build.VERSION.SDK_INT >= 34 ? m.createScreenCaptureIntent(MediaProjectionConfig.createConfigForDefaultDisplay()) : m.createScreenCaptureIntent(), SHARED);
   }

   @Override
   protected void onActivityResult(int code, int result, Intent data) {
      super.onActivityResult(code, result, data);
      if (code == SHARED && result == RESULT_OK && data != null) {
         ShareService.start(this, result, data);
         // What is to be seen is the phone, not this app.
         this.main.postDelayed(() -> this.moveTaskToBack(true), 700L);
      }
   }

   @Override
   protected void onResume() {
      super.onResume();
      this.web.evaluateJavascript("window.ossShare&&ossShare.state(" + ShareService.on() + "," + HandService.on() + ")", null);
   }

   // ------------------------------------------------------------ the back button

   /** On the phone of the game first; the app is left only from its first page. */
   private void back() {
      this.web.evaluateJavascript("window.goBack&&window.goBack()", used -> {
         if (!"true".equals(used)) {
            this.moveTaskToBack(true);
         }
      });
   }

   @Override
   @SuppressWarnings("deprecation")
   public void onBackPressed() {
      this.back();
   }

   @Override
   protected void onDestroy() {
      this.speaker(false);
      this.ring(false);
      this.wifi(false);
      this.main.removeCallbacks(this.tick);
      if (ShareService.sink == this.sink) {
         ShareService.sink = null;
         ShareService.stop();
      }

      this.web.destroy();
      super.onDestroy();
   }

   private void ring(boolean on) {
      Vibrator v = (Vibrator)this.getSystemService(Context.VIBRATOR_SERVICE);
      if (v == null) {
         return;
      }

      if (on) {
         v.vibrate(VibrationEffect.createWaveform(new long[]{0L, 700L, 900L}, 0));
      } else {
         v.cancel();
      }
   }

   private static final String BEFORE = "volume";
   private boolean speaking;

   /**
    * A call begins as loud as it goes: phones keep that low, for the ear. The keys on the side still change it. What it was is
    * written down, for Android may end the app in the middle of a call.
    */
   private void loud(AudioManager a, boolean on) {
      int call = AudioManager.STREAM_VOICE_CALL;
      SharedPreferences kept = this.getPreferences(MODE_PRIVATE);
      try {
         if (on) {
            if (!kept.contains(BEFORE)) {
               kept.edit().putInt(BEFORE, a.getStreamVolume(call)).apply();
            }

            a.setStreamVolume(call, a.getStreamMaxVolume(call), 0);
            this.setVolumeControlStream(call);
         } else if (kept.contains(BEFORE)) {
            a.setStreamVolume(call, kept.getInt(BEFORE, a.getStreamVolume(call)), 0);
            kept.edit().remove(BEFORE).apply();
            this.setVolumeControlStream(AudioManager.USE_DEFAULT_STREAM_TYPE);
         }
      } catch (SecurityException e) {
         // Do Not Disturb may forbid it.
      }
   }

   /** While the microphone is open Android plays a call into the earpiece; this phone is looked at, not held to the ear. */
   @SuppressWarnings("deprecation")
   private void speaker(boolean on) {
      AudioManager a = (AudioManager)this.getSystemService(Context.AUDIO_SERVICE);
      boolean begins = on && !this.speaking;
      this.speaking = on;
      if (!on) {
         // Each output has a volume of its own: put back while it is still the one of the call.
         this.loud(a, false);
         if (Build.VERSION.SDK_INT < 31) {
            a.setSpeakerphoneOn(false);
         } else {
            a.clearCommunicationDevice();
         }

         a.setMode(AudioManager.MODE_NORMAL);
         return;
      }

      a.setMode(AudioManager.MODE_IN_COMMUNICATION);
      if (begins) {
         // Android needs a moment to change over to the output chosen below.
         this.web.postDelayed(() -> {
            if (this.speaking) {
               this.loud(a, true);
            }
         }, 400L);
      }

      if (Build.VERSION.SDK_INT < 31) {
         a.setSpeakerphoneOn(!a.isWiredHeadsetOn() && !a.isBluetoothA2dpOn());
         return;
      }

      // Headphones, if there are any.
      AudioDeviceInfo best = null;
      for (AudioDeviceInfo d : a.getAvailableCommunicationDevices()) {
         int t = d.getType();
         if (t == AudioDeviceInfo.TYPE_BUILTIN_SPEAKER && best == null || t != AudioDeviceInfo.TYPE_BUILTIN_SPEAKER && t != AudioDeviceInfo.TYPE_BUILTIN_EARPIECE) {
            best = d;
         }
      }

      if (best != null) {
         a.setCommunicationDevice(best);
      }
   }

   /** What the page may call. Only our own page is ever shown in this window. */
   private final class Native {
      private boolean ringing;

      @JavascriptInterface
      public String model() {
         return Build.MODEL;
      }

      @JavascriptInterface
      public void awake(boolean on) {
         MainActivity.this.runOnUiThread(() -> {
            MainActivity.this.wifi(on);
            if (on) {
               MainActivity.this.getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            } else {
               MainActivity.this.getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            }
         });
      }

      @JavascriptInterface
      public void keyboard(boolean on) {
         MainActivity.this.runOnUiThread(() -> {
            View v = MainActivity.this.web;
            InputMethodManager m = (InputMethodManager)MainActivity.this.getSystemService(Context.INPUT_METHOD_SERVICE);
            if (on) {
               v.requestFocus();
               m.showSoftInput(v, 0);
            } else {
               m.hideSoftInputFromWindow(v.getWindowToken(), 0);
            }
         });
      }

      @JavascriptInterface
      public void prepare(boolean video) {
         MainActivity.this.runOnUiThread(() -> MainActivity.this.prepare(video));
      }

      @JavascriptInterface
      public void ring(boolean on) {
         MainActivity.this.runOnUiThread(() -> {
            if (on != this.ringing) {
               this.ringing = on;
               MainActivity.this.ring(on);
            }
         });
      }

      /** Asks Android, which asks the owner. */
      @JavascriptInterface
      public void share(boolean on) {
         if (on) {
            MainActivity.this.runOnUiThread(MainActivity.this::share);
         } else {
            ShareService.stop();
         }
      }

      /** To the switch that lets the game touch this phone: only its owner can move it. */
      @JavascriptInterface
      public void allowHand() {
         MainActivity.this.runOnUiThread(() -> MainActivity.this.startActivity(new Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS)));
      }

      /** Android keeps that switch grey for an app that did not come from a store, until it is allowed here. */
      @JavascriptInterface
      public void appInfo() {
         MainActivity.this.runOnUiThread(() -> MainActivity.this.startActivity(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, android.net.Uri.fromParts("package", MainActivity.this.getPackageName(), null))));
      }

      @JavascriptInterface
      public void shareWhole() {
         ShareService.whole();
      }

      @JavascriptInterface
      public void shareBits(int bits) {
         ShareService.bits(bits);
      }

      @JavascriptInterface
      public void shareWatched(boolean on) {
         ShareService.watched(on);
      }

      @JavascriptInterface
      public void handTouch(String kind, float x, float y) {
         HandService.touch(kind, x, y);
      }

      @JavascriptInterface
      public void handWheel(float x, float y, float by) {
         HandService.wheel(x, y, by);
      }

      @JavascriptInterface
      public void handKey(String key) {
         HandService.press(key);
      }

      @JavascriptInterface
      public void handText(String text) {
         HandService.write(text);
      }

      @JavascriptInterface
      public void speaker(boolean on) {
         MainActivity.this.runOnUiThread(() -> MainActivity.this.speaker(on));
      }
   }
}
