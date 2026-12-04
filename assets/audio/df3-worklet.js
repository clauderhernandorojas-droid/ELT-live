// DeepFilterNet3 AudioWorklet Processor with Real-Time Watchdog (ELT Live — MIT)
if (typeof TextDecoder === 'undefined') {
  globalThis.TextDecoder = class {
    decode(bytes) {
      if (!bytes) return '';
      const a = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes.buffer || bytes);
      let s = '';
      let i = 0;
      while (i < a.length) {
        const c = a[i++];
        if (c < 128) s += String.fromCharCode(c);
        else if (c < 224) s += String.fromCharCode(((c & 31) << 6) | (a[i++] & 63));
        else if (c < 240) s += String.fromCharCode(((c & 15) << 12) | ((a[i++] & 63) << 6) | (a[i++] & 63));
        else {
          const p = (((c & 7) << 18) | ((a[i++] & 63) << 12) | ((a[i++] & 63) << 6) | (a[i++] & 63)) - 65536;
          s += String.fromCharCode(55296 + (p >> 10), 56320 + (p & 1023));
        }
      }
      return s;
    }
  };
}

(function () {
  'use strict';

  const nowMs = () => (typeof performance !== 'undefined' && typeof performance.now === 'function')
    ? performance.now()
    : Date.now();

  let wasmExports;
  let cachedFloat32 = null;
  let cachedUint8 = null;
  let wasmVectorLen = 0;

  function getFloat32Memory() {
    if (cachedFloat32 === null || cachedFloat32.byteLength === 0) {
      cachedFloat32 = new Float32Array(wasmExports.memory.buffer);
    }
    return cachedFloat32;
  }

  function getUint8Memory() {
    if (cachedUint8 === null || cachedUint8.byteLength === 0) {
      cachedUint8 = new Uint8Array(wasmExports.memory.buffer);
    }
    return cachedUint8;
  }

  function getArrayU8(ptr, len) {
    ptr = ptr >>> 0;
    return getUint8Memory().subarray(ptr, ptr + len);
  }

  let textDecoder = new TextDecoder('utf-8', { ignoreBOM: true, fatal: true });
  textDecoder.decode();
  const MAX_SAFARI_DECODE = 2146435072;
  let decodedBytes = 0;

  function decodeString(ptr, len) {
    ptr = ptr >>> 0;
    decodedBytes += len;
    if (decodedBytes >= MAX_SAFARI_DECODE) {
      textDecoder = new TextDecoder('utf-8', { ignoreBOM: true, fatal: true });
      textDecoder.decode();
      decodedBytes = len;
    }
    return textDecoder.decode(getUint8Memory().subarray(ptr, ptr + len));
  }

  function addExternref(obj) {
    const idx = wasmExports.__externref_table_alloc();
    wasmExports.__wbindgen_externrefs.set(idx, obj);
    return idx;
  }

  function handleError(fn, args) {
    try {
      return fn.apply(this, args);
    } catch (err) {
      const idx = addExternref(err);
      wasmExports.__wbindgen_exn_store(idx);
    }
  }

  function passArrayF32(arg, malloc) {
    const ptr = malloc(arg.length * 4, 4) >>> 0;
    getFloat32Memory().set(arg, ptr / 4);
    wasmVectorLen = arg.length;
    return ptr;
  }

  const finalizer = typeof FinalizationRegistry === 'undefined'
    ? { register: () => {}, unregister: () => {} }
    : new FinalizationRegistry(ptr => wasmExports.__wbg_voiceclaritywasm_free(ptr, 1));

  class VoiceClarityWasm {
    constructor() {
      this.__wbg_ptr = wasmExports.voiceclaritywasm_new();
      finalizer.register(this, this.__wbg_ptr, this);
    }
    __destroy_into_raw() {
      const ptr = this.__wbg_ptr;
      this.__wbg_ptr = 0;
      finalizer.unregister(this);
      return ptr;
    }
    free() {
      const ptr = this.__destroy_into_raw();
      if (ptr) wasmExports.__wbg_voiceclaritywasm_free(ptr, 0);
    }
    get frame_size() {
      return wasmExports.voiceclaritywasm_frame_size(this.__wbg_ptr) >>> 0;
    }
    process(frame) {
      const ptr = passArrayF32(frame, wasmExports.__wbindgen_malloc);
      wasmExports.voiceclaritywasm_process(this.__wbg_ptr, ptr, wasmVectorLen, frame);
    }
    reset() {
      wasmExports.voiceclaritywasm_reset(this.__wbg_ptr);
    }
    set_attenuation_limit_db(db) {
      wasmExports.voiceclaritywasm_set_attenuation_limit_db(this.__wbg_ptr, db);
    }
    set_enabled(enabled) {
      wasmExports.voiceclaritywasm_set_enabled(this.__wbg_ptr, enabled);
    }
    set_presence_gain_db(db) {
      wasmExports.voiceclaritywasm_set_presence_gain_db(this.__wbg_ptr, db);
    }
  }

  function getWasmImports() {
    return {
      __proto__: null,
      './denoise_voice_core_bg.js': {
        __proto__: null,
        __wbg___wbindgen_copy_to_typed_array_caa344bd6a9e2ba2: function (ptr, len, target) {
          const p = ptr >>> 0;
          if (target instanceof Float32Array && (p & 3) === 0 && len === target.byteLength) {
            const src = getFloat32Memory();
            const start = p >>> 2;
            const n = target.length;
            for (let i = 0; i < n; i++) {
              target[i] = src[start + i];
            }
            return;
          }
          new Uint8Array(target.buffer, target.byteOffset, target.byteLength).set(getArrayU8(p, len));
        },
        __wbg___wbindgen_is_function_147961669f068cd4: (v) => typeof v === 'function',
        __wbg___wbindgen_is_object_3a2c414391dbf751: (v) => typeof v === 'object' && v !== null,
        __wbg___wbindgen_is_string_6541b0f6ecd4e8e5: (v) => typeof v === 'string',
        __wbg___wbindgen_is_undefined_4410e3c20a99fa97: (v) => v === undefined,
        __wbg___wbindgen_throw_bbadd78c1bac3a77: (ptr, len) => {
          throw new Error(decodeString(ptr, len));
        },
        __wbg_call_ec09a4cf93377d3a: function () {
          return handleError(function (fn, ctx, arg) { return fn.call(ctx, arg); }, arguments);
        },
        __wbg_crypto_38df2bab126b63dc: (v) => v.crypto,
        __wbg_getRandomValues_c44a50d8cfdaebeb: function () {
          return handleError(function (v, dst) { v.getRandomValues(dst); }, arguments);
        },
        __wbg_length_68a9d5278d084f4f: (v) => v.length,
        __wbg_msCrypto_bd5a034af96bcba6: (v) => v.msCrypto,
        __wbg_new_with_length_4b57a7a5dc67221c: (len) => new Uint8Array(len >>> 0),
        __wbg_node_84ea875411254db1: (v) => v.node,
        __wbg_process_44c7a14e11e9f69e: (v) => v.process,
        __wbg_prototypesetcall_956c7493c68e29b4: (ptr, len, dst) => {
          Uint8Array.prototype.set.call(getArrayU8(ptr, len), dst);
        },
        __wbg_randomFillSync_6c25eac9869eb53c: function () {
          return handleError(function (v, dst) { v.randomFillSync(dst); }, arguments);
        },
        __wbg_require_b4edbdcf3e2a1ef0: function () {
          return handleError(function () { return module.require; }, arguments);
        },
        __wbg_static_accessor_GLOBAL_60a4124bab7dcc9a: () => {
          const v = typeof global === 'undefined' ? null : global;
          return v == null ? 0 : addExternref(v);
        },
        __wbg_static_accessor_GLOBAL_THIS_95ca6460658b5d13: () => {
          const v = typeof globalThis === 'undefined' ? null : globalThis;
          return v == null ? 0 : addExternref(v);
        },
        __wbg_static_accessor_SELF_4c95f759a91e9aae: () => {
          const v = typeof self === 'undefined' ? null : self;
          return v == null ? 0 : addExternref(v);
        },
        __wbg_static_accessor_WINDOW_44b435597f9e9ee7: () => {
          const v = typeof window === 'undefined' ? null : window;
          return v == null ? 0 : addExternref(v);
        },
        __wbg_subarray_42216645a367cd7a: (v, a, b) => v.subarray(a >>> 0, b >>> 0),
        __wbg_versions_276b2795b1c6a219: (v) => v.versions,
        __wbindgen_cast_0000000000000001: (ptr, len) => getArrayU8(ptr, len),
        __wbindgen_cast_0000000000000002: (ptr, len) => decodeString(ptr, len),
        __wbindgen_init_externref_table: () => {
          const table = wasmExports.__wbindgen_externrefs;
          const offset = table.grow(4);
          table.set(0, undefined);
          table.set(offset + 0, undefined);
          table.set(offset + 1, null);
          table.set(offset + 2, true);
          table.set(offset + 3, false);
        }
      }
    };
  }

  function initWasmSync(wasmModuleOrBytes) {
    if (wasmExports !== undefined) return wasmExports;
    const mod = wasmModuleOrBytes instanceof WebAssembly.Module
      ? wasmModuleOrBytes
      : new WebAssembly.Module(wasmModuleOrBytes);
    const instance = new WebAssembly.Instance(mod, getWasmImports());
    wasmExports = instance.exports;
    cachedFloat32 = null;
    cachedUint8 = null;
    wasmExports.__wbindgen_start();
    return wasmExports;
  }

  class RingBuffer {
    constructor(capacity) {
      this.buf = new Float32Array(capacity);
      this.r = 0;
      this.w = 0;
      this.count = 0;
    }
    push(sample) {
      this.buf[this.w] = sample;
      this.w = (this.w + 1) % this.buf.length;
      if (this.count < this.buf.length) {
        this.count++;
      } else {
        this.r = (this.r + 1) % this.buf.length;
      }
    }
    pop() {
      const v = this.buf[this.r];
      this.r = (this.r + 1) % this.buf.length;
      this.count--;
      return v;
    }
    clear() {
      this.r = 0;
      this.w = 0;
      this.count = 0;
    }
  }

  const DEFAULT_FRAME_SIZE = 480; // 10 ms @ 48 kHz
  const REALTIME_BUDGET_MS = 9.0; // budget per 10 ms frame
  const MAX_CONSECUTIVE_BAD_BLOCKS = 5;
  const MAX_NO_INPUT_BLOCKS = 150; // ~400 ms @ 48 kHz (128 samples/quantum)

  class EltDeepFilter3Processor extends AudioWorkletProcessor {
    constructor(options) {
      super();
      const opts = (options && options.processorOptions) || {};
      this.core = null;
      this.frameSize = DEFAULT_FRAME_SIZE;
      this.inRing = new RingBuffer(DEFAULT_FRAME_SIZE * 16);
      this.outRing = new RingBuffer(DEFAULT_FRAME_SIZE * 16);
      this.frame = new Float32Array(DEFAULT_FRAME_SIZE);
      this.primed = false;
      this.primeThreshold = DEFAULT_FRAME_SIZE + 128;
      this.bypass = false;
      this.alive = true;
      this.fallbackSent = false;
      this.consecutiveBadBlocks = 0;
      this.pendingUnderrun = false;
      this.noInputBlocks = 0;
      this.prevInRingCount = 0;
      this.lastOutputSample = 0;
      this.fadeInTotal = 32;
      this.fadeInRemaining = 0;
      this.fadeStartSample = 0;

      this.port.onmessage = (evt) => {
        const msg = evt && evt.data;
        if (!msg) return;
        if (msg.type === 'set-bypass') {
          this.bypass = Boolean(msg.value);
          if (this.core) {
            try { this.core.set_enabled(!this.bypass); } catch (e) {}
          }
        } else if (msg.type === 'set-attenuation' && this.core && typeof msg.value === 'number') {
          try { this.core.set_attenuation_limit_db(msg.value); } catch (e) {}
        } else if (msg.type === 'destroy') {
          this.alive = false;
          this.bypass = true;
          if (this.core) {
            try { this.core.free(); } catch (e) {}
            this.core = null;
          }
        }
      };

      try {
        initWasmSync(opts.wasmModule);
        this.core = new VoiceClarityWasm();
        const detectedSize = this.core.frame_size || DEFAULT_FRAME_SIZE;
        this.frameSize = detectedSize;
        if (detectedSize !== DEFAULT_FRAME_SIZE) {
          this.inRing = new RingBuffer(detectedSize * 16);
          this.outRing = new RingBuffer(detectedSize * 16);
          this.frame = new Float32Array(detectedSize);
          this.primeThreshold = detectedSize + 128;
        }
        this.core.set_enabled(true);
        this.core.set_presence_gain_db(typeof opts.presenceGainDb === 'number' ? opts.presenceGainDb : 0);
        this.core.set_attenuation_limit_db(typeof opts.attenuationLimitDb === 'number' ? opts.attenuationLimitDb : 60);
        this.port.postMessage({ type: 'ready', frameSize: this.frameSize });
      } catch (err) {
        this.triggerFallback('init-error', 0, String(err));
      }
    }

    triggerFallback(reason, elapsedMs, detail) {
      this.bypass = true;
      if (this.fallbackSent) return;
      this.fallbackSent = true;
      try {
        this.port.postMessage({
          type: 'fallback',
          reason: reason || 'watchdog',
          elapsedMs: Number((elapsedMs || 0).toFixed(2)),
          consecutiveBadBlocks: this.consecutiveBadBlocks,
          detail: detail || ''
        });
      } catch (e) {}
    }

    process(inputs, outputs) {
      if (!this.alive) return false;
      const input = inputs[0] && inputs[0][0];
      const output = outputs[0] && outputs[0][0];
      if (!output) return true;

      if (this.bypass || !this.core) {
        if (input) output.set(input);
        else output.fill(0);
        return true;
      }

      try {
        if (input && input.length > 0) {
          const beforeCount = this.inRing.count;
          for (let i = 0; i < input.length; i++) {
            this.inRing.push(input[i]);
          }
          if (this.inRing.count > beforeCount || this.inRing.count >= this.frameSize) {
            this.noInputBlocks = 0;
          } else {
            this.noInputBlocks++;
          }
        } else {
          this.noInputBlocks++;
        }

        if (!this.primed && this.noInputBlocks >= MAX_NO_INPUT_BLOCKS) {
          this.triggerFallback('no-input-samples', 0, 'Sin muestras de entrada en ~400 ms');
          if (input) output.set(input);
          else output.fill(0);
          return true;
        }

        const fSize = this.frameSize;
        while (this.inRing.count >= fSize) {
          for (let i = 0; i < fSize; i++) {
            this.frame[i] = this.inRing.pop();
          }

          const t0 = nowMs();
          this.core.process(this.frame);
          const elapsed = nowMs() - t0;

          if (elapsed > REALTIME_BUDGET_MS || this.pendingUnderrun) {
            this.consecutiveBadBlocks++;
            this.pendingUnderrun = false;
            if (this.consecutiveBadBlocks >= MAX_CONSECUTIVE_BAD_BLOCKS) {
              this.triggerFallback(
                elapsed > REALTIME_BUDGET_MS ? 'cpu-overrun' : 'underrun',
                elapsed,
                '5 bloques consecutivos fuera de presupuesto tiempo real'
              );
              if (input) output.set(input);
              return true;
            }
          } else {
            this.consecutiveBadBlocks = 0;
          }

          for (let i = 0; i < fSize; i++) {
            this.outRing.push(this.frame[i]);
          }
        }

        if (!this.primed && this.outRing.count >= this.primeThreshold) {
          this.primed = true;
          this.fadeStartSample = this.lastOutputSample;
          this.fadeInRemaining = this.fadeInTotal;
        }

        if (this.primed) {
          let hadUnderrun = false;
          const outLen = output.length;
          for (let i = 0; i < outLen; i++) {
            if (this.outRing.count > 0) {
              let sample = this.outRing.pop();
              if (this.fadeInRemaining > 0) {
                const alpha = (this.fadeInTotal - this.fadeInRemaining + 1) / this.fadeInTotal;
                sample = this.fadeStartSample + (sample - this.fadeStartSample) * alpha;
                this.fadeInRemaining--;
              }
              output[i] = sample;
              this.lastOutputSample = sample;
            } else {
              // Suavizado exponencial en micro-underrun para evitar saltos abruptos de amplitud (clics)
              this.lastOutputSample *= 0.96;
              output[i] = this.lastOutputSample;
              this.fadeStartSample = this.lastOutputSample;
              this.fadeInRemaining = this.fadeInTotal;
              hadUnderrun = true;
            }
          }
          if (hadUnderrun) {
            this.pendingUnderrun = true;
          }
        } else {
          // Warm-up corto (30 ms): silencio limpio con fade-in al completar priming (sin salto de fase raw->procesado)
          output.fill(0);
          this.lastOutputSample = 0;
        }
      } catch (err) {
        this.triggerFallback('process-error', 0, String(err));
        if (input) output.set(input);
        else output.fill(0);
      }

      return true;
    }
  }

  registerProcessor('elt-deepfilter3-processor', EltDeepFilter3Processor);
})();
