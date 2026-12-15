const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const blocks = require('../block.json');
const toolbox = require('../toolbox.json');

const ids = ['esp32ai_time_part', 'esp32ai_formatted_time', 'esp32ai_time_ready'];
const parts = ['Year', 'Month', 'Day', 'Hour', 'Minute', 'Second'];

test('time blocks are available in Status and Activation in every locale', () => {
  const menu = toolbox.contents.find(item => item.name === '状态与激活');
  const types = menu.contents.map(item => item.type);
  for (const id of ids) assert.ok(types.includes(id));
  assert.deepEqual(ids.map(id => blocks.find(b => b.type === id).output), ['Number', 'String', 'Boolean']);
  const dir = path.join(__dirname, '../i18n');
  for (const name of fs.readdirSync(dir).filter(file => file.endsWith('.json'))) {
    const locale = require(path.join(dir, name));
    for (const id of ids) assert.ok(locale[id].message0, name);
    assert.deepEqual(locale.esp32ai_time_part.args0[0].options.map(option => option[1]), parts);
  }
});

test('clock code is shared and custom format text stays inside the C++ literal', () => {
  const snippets = new Map();
  const add = (tag, code) => snippets.set(tag, code);
  const Arduino = { forBlock: {}, addLibrary: add, addObject: add, addLoopBegin: add, ORDER_FUNCTION_CALL: 2 };
  const Blockly = { Extensions: { isRegistered: () => false, register() {}, registerMutator() {} } };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../generator.js'), 'utf8'), { Arduino, Blockly });
  const generate = (id, fields = {}) => {
    const [code, order] = Arduino.forBlock[id]({ getFieldValue: key => fields[key] }, Arduino);
    assert.equal(order, Arduino.ORDER_FUNCTION_CALL);
    return code;
  };
  assert.equal(snippets.size, 0);
  for (const PART of parts) {
    assert.equal(generate('esp32ai_time_part', { PART }), `XzaiClock::part(XzaiClock::Part::${PART})`);
  }
  assert.equal(generate('esp32ai_time_ready'), 'XzaiClock::ready()');
  assert.equal(generate('esp32ai_formatted_time'), 'XzaiClock::format("YYYY-MM-DD HH:mm:ss")');
  const FORMAT = 'yyyy年MM月dd日 "HH:mm:ss"';
  assert.equal(generate('esp32ai_formatted_time', { FORMAT }), 'XzaiClock::format(' + JSON.stringify(FORMAT) + ')');
  const source = [...snippets.values()].join('\n');
  assert.equal(source.match(/esp_sntp_init\(\)/g).length, 1);
  assert.match(source, /!esp_sntp_enabled\(\)/);
  assert.doesNotMatch(source, /delay\(|settimeofday\(|getLocalTime\(/);
});
