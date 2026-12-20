package com.jexi.assistant;

import android.content.Context;

/** Stub used by the "safe" build variant: offline Vosk recognition is not included. */
public class VoskEngine {

    public interface Listener {
        void onReady();

        void onPartial(String text);

        void onFinal(String text);

        void onError(String message);
    }

    public static boolean hasModel(Context ctx) {
        return false;
    }

    public void start(final Context ctx, final int maxMs, final Listener l) {
        l.onError("vosk_not_included");
    }

    public void stop() {
    }
}
