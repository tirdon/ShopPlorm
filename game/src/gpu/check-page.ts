// Script of gpu-check.html: runs the self-test and fills in the table.
import { runSelfTest, type CheckReport, type CheckRow } from './selftest.ts';

declare global { interface Window { gpuCheck?: CheckReport | { ok: false; error: string } } }

const tbody = document.getElementById('rows')!;
const status = document.getElementById('adapter')!;

function addRow(r: CheckRow) {
  const tr = document.createElement('tr');
  const cells: [string, string][] = [[r.name, ''], [r.ok ? 'Pass' : 'Fail', `r ${r.ok ? 'ok' : 'bad'}`], [r.detail, '']];
  for (const [text, cls] of cells) {
    const td = document.createElement('td');
    td.textContent = text;
    if (cls) td.className = cls;
    tr.append(td);
  }
  tbody.append(tr);
}

status.textContent = 'Running the kernels…';
runSelfTest(addRow).then(rep => {
  status.textContent = `Adapter: ${rep.adapter}. ${rep.ok ? 'All checks passed.' : 'Some checks failed.'}`;
  window.gpuCheck = rep;
}).catch((err: Error) => {
  status.textContent = `The check could not run: ${err.message}`;
  window.gpuCheck = { ok: false, error: err.message };
});
