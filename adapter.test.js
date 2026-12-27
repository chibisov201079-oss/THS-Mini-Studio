// node adapter.test.js — run browser scripts in a shared global scope
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const context = vm.createContext({window: {}});
for (const file of ['core.js', 'adapter-v1.js']) {
  vm.runInContext(fs.readFileSync(file, 'utf8'), context);
}
const api = context.window.Studio;
const v1 = {version:1, scenes:[{title:'Кадр', caption:'Тест', seconds:5, locked:true}]};
const report = api.inspectImport(v1);
assert.equal(report.normalizedProject.version, 2);
api.applyImport(report.normalizedProject);
const edited = JSON.parse(api.serialize());
edited.scenes[0].style.accent = 'bear';
assert.equal(api.inspectImport(edited).lockedTouched.length, 1);
assert.throws(() => api.applyImport(edited));
api.applyImport(edited, {confirmLockedOverwrite:true});
assert.equal(api.getState().project.scenes[0].style.accent, 'bear');
edited.scenes.push({...edited.scenes[0]});
assert.throws(() => api.inspectImport(edited));
v1.scenes[0].locked = 'false';
assert.throws(() => api.inspectImport(v1));
