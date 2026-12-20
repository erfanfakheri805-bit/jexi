package com.jexi.assistant;

import android.content.Context;
import android.os.Build;

/** Loads the Kotlin LiteRT-LM engine by name, so a missing library can never break the app. */
final class LlmBridge {
    private static LlmEngine engine;
    private static boolean loaded = false;

    private LlmBridge() {
    }

    static boolean available() {
        if (Build.VERSION.SDK_INT < 26) return false;
        try {
            Class.forName("com.jexi.assistant.KotlinLlmEngine", false, LlmBridge.class.getClassLoader());
            return true;
        } catch (Throwable t) {
            return false;
        }
    }

    static synchronized boolean loaded() {
        return loaded && engine != null;
    }

    static synchronized String load(Context ctx, String path) throws Exception {
        if (!available()) throw new IllegalStateException("llm_not_in_build");
        if (path == null || path.length() == 0) throw new IllegalArgumentException("no_path");
        if (engine == null) {
            engine = (LlmEngine) Class.forName("com.jexi.assistant.KotlinLlmEngine").getDeclaredConstructor().newInstance();
        }
        loaded = false;
        String r = engine.load(ctx.getApplicationContext(), path);
        loaded = true;
        return r;
    }

    static synchronized String generate(String system, String[] history, String user) throws Exception {
        if (engine == null || !loaded) throw new IllegalStateException("not_loaded");
        return engine.generate(system, history, user);
    }

    static synchronized void unload() {
        try {
            if (engine != null) engine.close();
        } catch (Throwable ignore) {
        }
        loaded = false;
    }
}
