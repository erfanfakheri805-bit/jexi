package com.jexi.assistant;

import android.os.Bundle;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    private static final String[] OPTIONAL_PLUGINS = {
            "com.jexi.assistant.JexiBrainPlugin",
            "com.jexi.assistant.JexiWakePlugin",
            "com.jexi.assistant.JexiMsgPlugin",
            "com.jexi.assistant.JexiVoicePlugin",
    };

    @SuppressWarnings({"unchecked", "rawtypes"})
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(JexiNativePlugin.class);
        for (String name : OPTIONAL_PLUGINS) {
            try {
                // present only when that optional component was built into this APK
                Class c = Class.forName(name);
                registerPlugin(c);
            } catch (Throwable ignored) {
            }
        }
        super.onCreate(savedInstanceState);
    }
}
