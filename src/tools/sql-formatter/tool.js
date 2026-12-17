// @ts-check
/**
 * SQL Formatter — UI. Processing lives in ./core.js and runs in ./worker.js (sql-formatter is
 * imported lazily there). SQL is only parsed and pretty-printed; it is never executed.
 */
import { createWorker } from '../../ui/workers.js';
import { mountFormatter } from '../_shared-formatters/ui.js';

const DIALECTS = [
  ['sql', 'Standard SQL'], ['bigquery', 'BigQuery'], ['clickhouse', 'ClickHouse'], ['db2', 'Db2'], ['db2i', 'Db2 for IBM i'],
  ['duckdb', 'DuckDB'], ['hive', 'Hive'], ['mariadb', 'MariaDB'], ['mysql', 'MySQL'], ['n1ql', 'N1QL (Couchbase)'],
  ['plsql', 'PL/SQL (Oracle)'], ['postgresql', 'PostgreSQL'], ['redshift', 'Redshift'], ['singlestoredb', 'SingleStoreDB'],
  ['snowflake', 'Snowflake'], ['spark', 'Spark SQL'], ['sqlite', 'SQLite'], ['tidb', 'TiDB'], ['trino', 'Trino / Presto'],
  ['tsql', 'T-SQL (SQL Server)'],
].map(([value, label]) => ({ value, label }));

/** @type {import('../../registry/types.js').ToolModule} */
export default {
  mount(ctx) {
    const worker = createWorker(() => new Worker(new URL('./worker.js', import.meta.url), { type: 'module' }),
      { fallback: (payload) => import('./core.js').then((m) => m.run(payload)) });
    ctx.onCleanup(() => worker.dispose());

    mountFormatter(ctx, {
      tool: 'sql',
      name: 'SQL',
      ext: 'sql',
      mime: 'application/sql',
      accept: '.sql,text/plain,application/sql',
      placeholder: 'Paste or type SQL to format\u2026\n\nselect id, name from users where active = 1 order by name',
      emptyMessage: 'Input is empty. Paste or upload some SQL first.',
      outputTitle: 'Formatted SQL',
      ops: ['beautify'],
      labels: { beautify: 'Format' },
      optionGroups: [{ label: 'Options', options: [
        { key: 'language', def: 'sql', item: { type: 'select', id: 'optDialect', label: 'Dialect', options: DIALECTS } },
        { key: 'indent', def: '2', item: { type: 'select', id: 'optIndent', label: 'Indentation',
          options: [{ value: '2', label: '2 spaces' }, { value: '4', label: '4 spaces' }, { value: 'tab', label: 'Tab' }] } },
        { key: 'keywordCase', def: 'upper', item: { type: 'select', id: 'optKeywordCase', label: 'Keyword case',
          options: [{ value: 'upper', label: 'UPPERCASE' }, { value: 'lower', label: 'lowercase' }, { value: 'preserve', label: 'As written' }] } },
      ] }],
      engine: () => worker,
      preload: [{ engine: worker, payload: { tool: 'sql', op: 'load' } }],
    });
  },
};
