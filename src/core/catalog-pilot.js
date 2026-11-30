/**
 * Catálogo SQLite opt-in. Não substitui o project.json, nem reserva IDs no Drive.
 * Recebe DatabaseSync para permitir testes isolados e não carregar SQLite no app.
 */
export function openCatalog(db) {
  db.exec(`
    PRAGMA foreign_keys=ON;
    PRAGMA busy_timeout=5000;
    CREATE TABLE IF NOT EXISTS project_index (
      project_id TEXT PRIMARY KEY, project_path TEXT NOT NULL, revision INTEGER NOT NULL,
      kind TEXT NOT NULL, title TEXT NOT NULL, thumbnail_variant TEXT,
      thumbnail_path TEXT, assets_json TEXT NOT NULL, sync_state TEXT
    );
    CREATE TABLE IF NOT EXISTS pilot_reservations (
      number INTEGER PRIMARY KEY AUTOINCREMENT,
      operation_key TEXT NOT NULL UNIQUE,
      kind TEXT NOT NULL CHECK(kind IN ('long','short')),
      parent_number INTEGER REFERENCES pilot_reservations(number)
    );
  `);
  return {
    index(project) {
      if (!project.id || !project.path || !Number.isSafeInteger(project.revision) || project.revision < 0) throw new Error('Projeto inválido');
      db.prepare(`INSERT INTO project_index VALUES (?,?,?,?,?,?,?,?,?)
        ON CONFLICT(project_id) DO UPDATE SET project_path=excluded.project_path,
        revision=excluded.revision,kind=excluded.kind,title=excluded.title,
        thumbnail_variant=excluded.thumbnail_variant,thumbnail_path=excluded.thumbnail_path,
        assets_json=excluded.assets_json,sync_state=excluded.sync_state
        WHERE excluded.revision >= project_index.revision`).run(
        project.id,project.path,project.revision,project.kind||'unknown',project.title||'',
        project.thumbnailVariant??null,project.thumbnailPath??null,
        JSON.stringify(project.assets||[]),project.syncState??null);
    },
    list() { return db.prepare('SELECT * FROM project_index ORDER BY project_id').all(); },
    reserve({operationKey,kind,parentNumber=null}) {
      if(typeof operationKey!=='string'||!operationKey.trim()||!['long','short'].includes(kind)) throw new Error('Reserva inválida');
      if(parentNumber!==null&&(kind!=='short'||!Number.isSafeInteger(parentNumber)||parentNumber<1))throw new Error('Vínculo inválido');
      db.exec('BEGIN IMMEDIATE');
      try{
        const find=db.prepare('SELECT * FROM pilot_reservations WHERE operation_key=?');
        let row=find.get(operationKey);
        if(row && (row.kind!==kind||row.parent_number!==parentNumber))throw new Error('Chave de operação já utilizada com outros dados');
        if(!row){
          if(parentNumber!==null&&db.prepare('SELECT kind FROM pilot_reservations WHERE number=?').get(parentNumber)?.kind!=='long')throw new Error('Vídeo longo de origem não encontrado');
          db.prepare('INSERT INTO pilot_reservations(operation_key,kind,parent_number) VALUES(?,?,?)').run(operationKey,kind,parentNumber);
          row=find.get(operationKey);
        }
        db.exec('COMMIT');return row;
      }catch(error){db.exec('ROLLBACK');throw error;}
    }
  };
}
