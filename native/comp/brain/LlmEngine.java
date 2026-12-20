package com.jexi.assistant;

import android.content.Context;

/** Tiny interface so the Java side never touches Kotlin/LiteRT-LM classes directly. */
public interface LlmEngine {
    String load(Context ctx, String modelPath) throws Exception;

    String generate(String system, String[] history, String user) throws Exception;

    void close();
}
