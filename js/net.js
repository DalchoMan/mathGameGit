/* ============================================================
   Транспорт для сетевой игры.

   Основной вариант — Supabase Realtime Broadcast.
   Если ключи не настроены, используется BroadcastChannel:
   это позволяет тестировать лобби и бой в двух вкладках
   одного браузера без сервера.
   ============================================================ */

(function () {
  "use strict";

  const SUPABASE_CDN =
    "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/dist/umd/supabase.js";
  const CHANNEL_PREFIX = "mathbattle-room-";
  const SUPABASE_TOPIC_PREFIX = "mathbattle:";

  let sdkPromise = null;

  function randomId() {
    return (
      Math.random().toString(36).slice(2, 10) +
      Math.random().toString(36).slice(2, 6)
    );
  }

  function loadSupabaseSdk() {
    if (window.supabase) return Promise.resolve(window.supabase);
    if (sdkPromise) return sdkPromise;
    sdkPromise = new Promise(function (resolve, reject) {
      const script = document.createElement("script");
      const timer = setTimeout(function () {
        reject(new Error("Превышено время загрузки Supabase SDK."));
      }, 12000);
      script.src = SUPABASE_CDN;
      script.async = true;
      script.onload = function () {
        clearTimeout(timer);
        if (window.supabase) resolve(window.supabase);
        else reject(new Error("Supabase SDK загрузился, но не найден."));
      };
      script.onerror = function () {
        clearTimeout(timer);
        reject(new Error("Не удалось загрузить Supabase SDK."));
      };
      document.head.appendChild(script);
    });
    return sdkPromise;
  }

  class LocalTransport {
    constructor(room, onMessage) {
      if (typeof BroadcastChannel === "undefined") {
        throw new Error("Браузер не поддерживает BroadcastChannel.");
      }
      this.mode = "local";
      this.id = randomId();
      this.ready = true;
      this.readyPromise = Promise.resolve(true);
      this.channel = new BroadcastChannel(CHANNEL_PREFIX + room);
      this.channel.onmessage = (event) => {
        const message = event.data;
        if (!message || message.sender === this.id) return;
        onMessage(message.data, message.sender);
      };
    }

    send(data) {
      try {
        this.channel.postMessage({ sender: this.id, data });
      } catch (error) {
        /* noop */
      }
    }

    close() {
      try {
        this.channel.close();
      } catch (error) {
        /* noop */
      }
    }
  }

  class SupabaseTransport {
    constructor(client, channel, id, onMessage) {
      this.mode = "supabase";
      this.id = id;
      this.client = client;
      this.channel = channel;
      this.ready = false;
      this.queue = [];
      this.readyPromise = new Promise((resolve) => {
        this.resolveReady = resolve;
      });

      channel.on("broadcast", { event: "msg" }, (payload) => {
        const body = payload && payload.payload ? payload.payload : payload;
        if (!body || body.sender === this.id) return;
        onMessage(body.data, body.sender);
      });

      channel.subscribe((status) => {
        if (status === "SUBSCRIBED") {
          this.ready = true;
          if (this.resolveReady) this.resolveReady(true);
          const queued = this.queue.splice(0);
          queued.forEach((data) => this.sendNow(data));
        } else if (
          status === "CHANNEL_ERROR" ||
          status === "TIMED_OUT" ||
          status === "CLOSED"
        ) {
          if (this.resolveReady) this.resolveReady(false);
        }
      });
    }

    sendNow(data) {
      try {
        const result = this.channel.send({
          type: "broadcast",
          event: "msg",
          payload: { sender: this.id, data },
        });
        if (result && typeof result.catch === "function") {
          result.catch(function () { /* noop */ });
        }
      } catch (error) {
        /* noop */
      }
    }

    send(data) {
      if (this.ready) this.sendNow(data);
      else this.queue.push(data);
    }

    close() {
      try {
        this.channel.unsubscribe();
      } catch (error) {
        /* noop */
      }
    }
  }

  async function createTransport(room, onMessage) {
    const config = window.MATH_BATTLE_SUPABASE || {};

    if (config.url && config.anonKey) {
      const sdk = await loadSupabaseSdk();
      const client = sdk.createClient(config.url, config.anonKey);
      const channel = client.channel(SUPABASE_TOPIC_PREFIX + room, {
        config: { broadcast: { self: false } },
      });
      return new SupabaseTransport(client, channel, randomId(), onMessage);
    }

    return new LocalTransport(room, onMessage);
  }

  window.MathBattleNet = {
    create: createTransport,
    randomId,
    isConfigured: function () {
      const config = window.MATH_BATTLE_SUPABASE || {};
      return Boolean(config.url && config.anonKey);
    },
  };
})();
