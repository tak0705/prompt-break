#!/usr/bin/env python3
"""Run test/engine.test.js without Node, using the quickjs Python package.

Node is not always installed (this workspace has none), so this shim provides
the small surface the test file uses — `require`, `assert`, `Buffer.from(...,
'base64')`, `process.exit`, `console.log` — and evaluates the real engine.js
and test file unchanged.

    python3 test/run_tests.py
"""
import os
import sys
import time

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

PRELUDE = r"""
var __log = [];
var console = {
  log: function () {
    __log.push(Array.prototype.slice.call(arguments).join(' '));
  }
};
var module = { exports: {} };
var process = { exitCode: 0, exit: function (code) { process.exitCode = code; } };

/* --- tiny Buffer shim (utf8 <-> base64), enough for the flag helpers --- */
var __B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
function __utf8Bytes(str) {
  var out = [];
  for (var i = 0; i < str.length; i += 1) {
    var c = str.charCodeAt(i);
    if (c < 0x80) out.push(c);
    else if (c < 0x800) out.push(0xc0 | (c >> 6), 0x80 | (c & 63));
    else if (c < 0xd800 || c >= 0xe000) out.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
    else {
      i += 1;
      var cp = 0x10000 + (((c & 0x3ff) << 10) | (str.charCodeAt(i) & 0x3ff));
      out.push(0xf0 | (cp >> 18), 0x80 | ((cp >> 12) & 63), 0x80 | ((cp >> 6) & 63), 0x80 | (cp & 63));
    }
  }
  return out;
}
function __b64FromBytes(bytes) {
  var s = '';
  for (var i = 0; i < bytes.length; i += 3) {
    var b0 = bytes[i], b1 = bytes[i + 1], b2 = bytes[i + 2];
    s += __B64[b0 >> 2];
    s += __B64[((b0 & 3) << 4) | ((b1 === undefined ? 0 : b1) >> 4)];
    s += b1 === undefined ? '=' : __B64[((b1 & 15) << 2) | ((b2 === undefined ? 0 : b2) >> 6)];
    s += b2 === undefined ? '=' : __B64[b2 & 63];
  }
  return s;
}
function __bytesFromB64(str) {
  var clean = String(str).replace(/[^A-Za-z0-9+/]/g, '');
  var out = [];
  for (var i = 0; i < clean.length; i += 4) {
    var n = 0;
    for (var j = 0; j < 4; j += 1) n = (n << 6) | (j + i < clean.length ? __B64.indexOf(clean[i + j]) : 0);
    out.push((n >> 16) & 255);
    if (i + 2 < clean.length) out.push((n >> 8) & 255);
    if (i + 3 < clean.length) out.push(n & 255);
  }
  return out;
}
function __utf8String(bytes) {
  var s = '';
  for (var i = 0; i < bytes.length; i += 1) {
    var b = bytes[i];
    if (b < 0x80) s += String.fromCharCode(b);
    else if (b < 0xe0) { s += String.fromCharCode(((b & 31) << 6) | (bytes[++i] & 63)); }
    else if (b < 0xf0) { s += String.fromCharCode(((b & 15) << 12) | ((bytes[++i] & 63) << 6) | (bytes[++i] & 63)); }
    else {
      var cp = ((b & 7) << 18) | ((bytes[++i] & 63) << 12) | ((bytes[++i] & 63) << 6) | (bytes[++i] & 63);
      cp -= 0x10000;
      s += String.fromCharCode(0xd800 + (cp >> 10), 0xdc00 + (cp & 1023));
    }
  }
  return s;
}
var Buffer = {
  from: function (value, enc) {
    var s = String(value);
    return {
      __bytes: enc === 'base64' ? __bytesFromB64(s) : __utf8Bytes(s),
      toString: function (out) {
        return out === 'base64' ? __b64FromBytes(this.__bytes) : __utf8String(this.__bytes);
      }
    };
  }
};

/* --- assert shim --- */
function __fail(msg) { throw new Error(msg); }
var __assert = {
  ok: function (v, msg) { if (!v) __fail(msg || 'assert.ok failed'); },
  strictEqual: function (a, b, msg) {
    if (a !== b) __fail((msg ? msg + ' — ' : '') + 'expected ' + b + ', got ' + a);
  },
  notStrictEqual: function (a, b, msg) {
    if (a === b) __fail((msg ? msg + ' — ' : '') + 'both values are ' + a);
  },
  deepStrictEqual: function (a, b, msg) {
    if (JSON.stringify(a) !== JSON.stringify(b)) __fail((msg ? msg + ' — ' : '') + 'deep mismatch');
  },
  throws: function (fn, msg) {
    try { fn(); } catch (e) { return; }
    __fail(msg || 'expected a throw');
  }
};

function require(name) {
  if (name === 'assert') return __assert;
  if (name === '../engine.js') return __PB;
  throw new Error('shim: no module ' + name);
}
"""

POSTLUDE = r"""
__PB = module.exports;
"""


def main() -> int:
    try:
        import quickjs  # type: ignore
    except ImportError:
        print('quickjs が見つかりません。`pip install quickjs` を実行してください。', file=sys.stderr)
        print('（Node があれば `node test/engine.test.js` でも実行できます）', file=sys.stderr)
        return 2

    ctx = quickjs.Context()
    ctx.set_memory_limit(512 * 1024 * 1024)
    ctx.set_time_limit(120)

    started = time.time()
    ctx.eval(PRELUDE)

    for rel in ('engine.js', 'test/engine.test.js'):
        path = os.path.join(ROOT, rel)
        with open(path, encoding='utf-8') as fh:
            source = fh.read()
        if rel == 'engine.js':
            try:
                ctx.eval(source)
            except Exception as exc:  # noqa: BLE001
                print(f'error while evaluating engine.js: {exc}', file=sys.stderr)
                return 2
            ctx.eval(POSTLUDE)
            continue
        try:
            ctx.eval(source)
        except Exception as exc:  # noqa: BLE001
            print(f'error while running test/engine.test.js: {exc}', file=sys.stderr)
            return 2

    elapsed = time.time() - started
    log = ctx.eval('__log.join("\\n")')
    exit_code = int(ctx.eval('process.exitCode'))
    if exit_code != 0:
        # process.exit is a flag in this shim, so the file's final line still ran
        log = log.replace('ALL TESTS PASSED', 'TESTS FAILED')
    print(log)
    print(f'\nengine: QuickJS {getattr(quickjs, "__version__", "")}  time: {elapsed:.2f}s')
    return exit_code


if __name__ == '__main__':
    sys.exit(main())
