package com.jexi.assistant;

/** One-shot flag the assistant button sets so the web UI starts listening right away. */
final class LaunchFlag {
    private static volatile String value = "";

    private LaunchFlag() {
    }

    static void set(String v) {
        value = v == null ? "" : v;
    }

    static String take() {
        String t = value;
        value = "";
        return t;
    }
}
