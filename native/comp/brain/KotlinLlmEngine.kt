package com.jexi.assistant

import android.content.Context
import com.google.ai.edge.litertlm.Backend
import com.google.ai.edge.litertlm.Contents
import com.google.ai.edge.litertlm.ConversationConfig
import com.google.ai.edge.litertlm.Engine
import com.google.ai.edge.litertlm.EngineConfig
import com.google.ai.edge.litertlm.Message
import com.google.ai.edge.litertlm.SamplerConfig

/** On-device LLM (Google LiteRT-LM). Runs fully offline once the model file is on the phone. */
class KotlinLlmEngine : LlmEngine {
    private var engine: Engine? = null

    override fun load(ctx: Context, modelPath: String): String {
        close()
        val cfg = EngineConfig(
            modelPath = modelPath,
            backend = Backend.CPU(),
            cacheDir = ctx.cacheDir.absolutePath,
        )
        val e = Engine(cfg)
        e.initialize()
        engine = e
        return "ok"
    }

    override fun generate(system: String, history: Array<String>, user: String): String {
        val e = engine ?: throw IllegalStateException("not_loaded")
        val initial = ArrayList<Message>()
        var i = 0
        while (i + 1 < history.size) {
            initial.add(Message.user(history[i]))
            initial.add(Message.model(history[i + 1]))
            i += 2
        }
        val conf = ConversationConfig(
            systemInstruction = Contents.of(system),
            initialMessages = initial,
            samplerConfig = SamplerConfig(topK = 20, topP = 0.9, temperature = 0.6),
        )
        val out = e.createConversation(conf).use { c ->
            c.sendMessage(user).toString()
        }
        return out
    }

    override fun close() {
        try {
            engine?.close()
        } catch (t: Throwable) {
            // ignore
        }
        engine = null
    }
}
