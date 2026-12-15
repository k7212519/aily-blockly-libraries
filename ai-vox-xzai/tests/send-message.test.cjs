const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function setup() {
  const snippets = new Map();
  const add = (tag, code) => snippets.set(tag, code);
  const Arduino = {
    forBlock: {}, addLibrary: add, addObject: add, ORDER_ATOMIC: 0,
    valueToCode: (block, name) => block.inputs[name]
  };
  const Blockly = { Extensions: { isRegistered: () => false, register() {}, registerMutator() {} } };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../generator.js'), 'utf8'), { Arduino, Blockly });
  const generate = block => Arduino.forBlock.esp32ai_sendtext(block, Arduino);
  return { snippets, generate };
}

test('send passes plain text to the engine and never returns from the surrounding task', () => {
  const { snippets, generate } = setup();
  const prompt = '请读出 "你好"\nC:\\folder';
  const code = generate({ getInputTargetBlock: () => ({ type: 'text', getFieldValue: () => prompt }) });
  assert.equal(code, `xzaiSendMessage(${JSON.stringify(prompt)});\n`);
  const source = [...snippets.values(), code].join('\n');
  assert.match(source, /SendChatText\(/);
  assert.doesNotMatch(source, /Advance\(|GetCurrentState\(|delay|while\s*\(|return;|listen|detect/);
});

test('dynamic inputs are evaluated once and multiple blocks reuse the same helper', () => {
  const { snippets, generate } = setup();
  for (const value of ['readSensor()', 'String("时间") + clockText', 'message', '42', 'emotion.c_str()']) {
    const code = generate({ getInputTargetBlock: () => null, inputs: { sendmessage: value } });
    assert.equal(code, `xzaiSendMessage(${value});\n`);
  }
  assert.equal(snippets.size, 2);
  assert.equal(generate({ getInputTargetBlock: () => null, inputs: {} }), 'xzaiSendMessage("");\n');
});
