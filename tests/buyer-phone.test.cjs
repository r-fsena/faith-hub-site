const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const source = fs.readFileSync(path.resolve(__dirname, '../src/event-commerce/buyerPhone.ts'), 'utf8');
const moduleValue = { exports: {} };
new Function('module', 'exports', ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText)(moduleValue, moduleValue.exports);
const { normalizeBuyerPhone } = moduleValue.exports;

test('Brazilian mobile numbers with DDD normalize to the account attribute without duplicating country code', () => {
  assert.equal(normalizeBuyerPhone('(11) 99999-0000'), '+5511999990000');
  assert.equal(normalizeBuyerPhone(' 21 98888.0000 '), '+5521988880000');
  assert.equal(normalizeBuyerPhone('+55 (11) 99999-0000'), '+5511999990000');
  assert.equal(normalizeBuyerPhone('55 11 99999-0000'), '+5511999990000');
  assert.equal(normalizeBuyerPhone('(55) 99999-0000'), '+5555999990000');
});

test('international numbers preserve the explicitly provided country code in E.164', () => {
  assert.equal(normalizeBuyerPhone('+351 912 345 678'), '+351912345678');
  assert.equal(normalizeBuyerPhone('+1 (202) 555-0123'), '+12025550123');
  assert.equal(normalizeBuyerPhone('+44 7700 900123'), '+447700900123');
});

test('missing, ambiguous, malformed and oversized numbers are rejected before Cognito signup', () => {
  assert.throws(() => normalizeBuyerPhone(''), /Informe seu celular/);
  for (const value of ['123', '99999-0000', '(00) 99999-0000', '(11) 3333-0000', '+55 11 3333-0000', '+55 11 9999-0000', '351 912 345 678', '+0123456789', '++351912345678', '+351+912345678', '+351912345678 ramal 2', '+1234567890123456', '00351912345678'])
    assert.throws(() => normalizeBuyerPhone(value), /celular válido/, value);
});
