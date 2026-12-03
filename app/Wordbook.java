package online.zgcc.yandu;

import android.content.ContentValues;
import android.database.Cursor;
import android.database.DatabaseUtils;
import android.database.sqlite.SQLiteDatabase;
import android.webkit.JavascriptInterface;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;
import java.text.Normalizer;
import java.util.Locale;
import java.util.HashMap;
import java.util.Map;

public final class Wordbook {
    private final SQLiteDatabase db;

    public Wordbook(SQLiteDatabase db) {
        this.db = db;
        db.execSQL("CREATE TABLE IF NOT EXISTS words (" +
                "id INTEGER PRIMARY KEY AUTOINCREMENT, spelling TEXT NOT NULL UNIQUE, " +
                "english TEXT NOT NULL, bank TEXT NOT NULL DEFAULT 'new')");
        db.execSQL("CREATE TABLE IF NOT EXISTS word_meanings (" +
                "word_id INTEGER NOT NULL, meaning TEXT NOT NULL, UNIQUE(word_id, meaning))");
        db.execSQL("CREATE TABLE IF NOT EXISTS word_senses (" +
                "word_id INTEGER NOT NULL, pos TEXT NOT NULL, definition TEXT NOT NULL, UNIQUE(word_id,pos,definition))");
        db.beginTransaction();
        try {
            if (db.getVersion() == 0) {
                db.execSQL("CREATE TABLE legacy_meanings (word_id INTEGER NOT NULL, meaning TEXT NOT NULL, PRIMARY KEY(word_id,meaning))");
                db.execSQL("CREATE TABLE review_aliases (original TEXT NOT NULL, lemma TEXT NOT NULL, PRIMARY KEY(original,lemma))");
                db.execSQL("INSERT INTO legacy_meanings SELECT word_id,meaning FROM word_meanings");
                db.execSQL("ALTER TABLE word_senses ADD COLUMN ordinal INTEGER NOT NULL DEFAULT 9999");
                db.execSQL("ALTER TABLE word_meanings ADD COLUMN pos TEXT NOT NULL DEFAULT ''");
                db.setVersion(1);
            }
            db.setTransactionSuccessful();
        } finally {
            db.endTransaction();
        }
    }

    private String spelling(String word) {
        return Normalizer.normalize(word.trim(), Normalizer.Form.NFKC).toLowerCase(Locale.ROOT)
                .replace('’', '\'').replace('‐', '-').replace('‑', '-');
    }

    @JavascriptInterface public boolean containsEntry(String word, String meaning) {
        try (Cursor rows = db.rawQuery("SELECT 1 FROM words w JOIN word_meanings m ON m.word_id=w.id " +
                "WHERE w.spelling=? AND m.meaning=? AND EXISTS (SELECT 1 FROM word_senses s WHERE s.word_id=w.id)", new String[]{spelling(word), meaning.trim()})) {
            return rows.moveToFirst();
        }
    }

    @JavascriptInterface public boolean addEntry(String json, String meaning) throws JSONException {
        DictionaryEntry entry = new DictionaryEntry(json);
        String key = spelling(entry.lemma);
        if (meaning.trim().isEmpty()) return false;
        db.beginTransaction();
        try {
            db.execSQL("INSERT OR IGNORE INTO words(spelling,english) VALUES (?,?)", new Object[]{key, entry.lemma});
            long id = DatabaseUtils.longForQuery(db, "SELECT id FROM words WHERE spelling=?", new String[]{key});
            saveDefinitions(id, entry, meaning.trim());
            if (entry.contextPos.isEmpty()) db.execSQL("INSERT OR IGNORE INTO legacy_meanings VALUES (?,?)", new Object[]{id,meaning.trim()});
            else db.delete("legacy_meanings","word_id=? AND meaning=?",new String[]{String.valueOf(id),meaning.trim()});
            db.setTransactionSuccessful();
            return true;
        } finally {
            db.endTransaction();
        }
    }

    private void saveDefinitions(long id, DictionaryEntry entry, String meaning) throws JSONException {
        db.execSQL("INSERT OR IGNORE INTO word_meanings(word_id,meaning) VALUES (?,?)", new Object[]{id, meaning});
        boolean ranked = !entry.contextPos.isEmpty();
        if (ranked) {
            entry.requireRanked();
            db.execSQL("UPDATE word_meanings SET pos=? WHERE word_id=? AND meaning=?",new Object[]{entry.contextPos,id,meaning});
            db.execSQL("UPDATE word_senses SET ordinal=9999 WHERE word_id=?",new Object[]{id});
        }
        for (int i = 0; i < entry.senses.length(); i++) {
            JSONObject group = entry.senses.getJSONObject(i);
            String pos = group.getString("pos").trim();
            JSONArray definitions = group.getJSONArray("definitions");
            for (int j = 0; j < definitions.length(); j++) {
                String definition = definitions.getString(j).trim();
                if (ranked) db.execSQL("INSERT OR REPLACE INTO word_senses(word_id,pos,definition,ordinal) VALUES (?,?,?,?)",
                        new Object[]{id,pos,definition,j});
                else db.execSQL("INSERT OR IGNORE INTO word_senses(word_id,pos,definition) VALUES (?,?,?)",new Object[]{id,pos,definition});
            }
        }
    }

    @JavascriptInterface public String pendingUpgrades() throws JSONException {
        JSONArray result = new JSONArray();
        try (Cursor rows = db.rawQuery("SELECT w.id,w.english,m.meaning FROM legacy_meanings m " +
                "JOIN words w ON w.id=m.word_id ORDER BY w.id,m.rowid", null)) {
            while (rows.moveToNext()) result.put(new JSONObject().put("id",rows.getLong(0))
                    .put("word",rows.getString(1)).put("meaning",rows.getString(2)));
        }
        return result.toString();
    }

    @JavascriptInterface public String sourceLookups(String meaning) {
        JSONArray keys = new JSONArray();
        try (Cursor rows = db.rawQuery("SELECT key FROM translations WHERE key GLOB 'paper-v1:*' AND value=?", new String[]{meaning})) {
            while (rows.moveToNext()) keys.put(rows.getString(0));
        }
        return keys.toString();
    }

    @JavascriptInterface public String reviewAliases() throws JSONException {
        JSONObject aliases = new JSONObject();
        try (Cursor rows = db.rawQuery("SELECT original,lemma FROM review_aliases", null)) {
            while (rows.moveToNext()) {
                String key = rows.getString(0);
                if (!aliases.has(key)) aliases.put(key,new JSONArray());
                aliases.getJSONArray(key).put(rows.getString(1));
            }
        }
        return aliases.toString();
    }

    private int reviewPriority(String bank) {
        switch (bank) {
            case "forgot": return 3;
            case "fuzzy": return 2;
            case "known": return 1;
            default: return 0;
        }
    }

    @JavascriptInterface public long upgradeMeaning(long sourceId, String meaning, String json) throws JSONException {
        DictionaryEntry entry = new DictionaryEntry(json);
        entry.requireRanked();
        String lemma = spelling(entry.lemma);
        String[] sourceArg = {String.valueOf(sourceId)};
        String[] meaningArgs = {sourceArg[0], meaning};
        db.beginTransaction();
        try {
            String original, bank;
            try (Cursor row = db.rawQuery("SELECT w.spelling,w.bank FROM words w JOIN legacy_meanings m ON m.word_id=w.id " +
                    "WHERE w.id=? AND m.meaning=?", meaningArgs)) {
                if (!row.moveToFirst()) return 0; // Deleted or completed while the request was in flight.
                original = row.getString(0);
                bank = row.getString(1);
            }
            long target;
            try (Cursor row = db.rawQuery("SELECT id,bank FROM words WHERE spelling=?", new String[]{lemma})) {
                if (row.moveToFirst()) {
                    target = row.getLong(0);
                    if (reviewPriority(bank) > reviewPriority(row.getString(1))) move(target,bank);
                } else if (DatabaseUtils.queryNumEntries(db,"word_meanings","word_id=?",sourceArg) == 1
                        && DatabaseUtils.queryNumEntries(db,"word_senses","word_id=?",sourceArg) == 0) {
                    db.execSQL("UPDATE words SET spelling=?,english=? WHERE id=?",new Object[]{lemma,entry.lemma,sourceId});
                    target = sourceId;
                } else {
                    ContentValues values = new ContentValues();
                    values.put("spelling",lemma); values.put("english",entry.lemma); values.put("bank",bank);
                    target = db.insertOrThrow("words",null,values);
                }
            }
            saveDefinitions(target,entry,meaning);
            if (!original.equals(lemma)) db.execSQL("INSERT OR IGNORE INTO review_aliases VALUES (?,?)",new Object[]{original,lemma});
            db.delete("legacy_meanings","word_id=? AND meaning=?",meaningArgs);
            if (target != sourceId) {
                db.delete("word_meanings","word_id=? AND meaning=?",meaningArgs);
                if (DatabaseUtils.queryNumEntries(db,"word_meanings","word_id=?",sourceArg) == 0) remove(sourceId);
            }
            db.setTransactionSuccessful();
            return target;
        } finally {
            db.endTransaction();
        }
    }

    @JavascriptInterface public String list() throws JSONException {
        JSONArray entries = new JSONArray();
        JSONArray meanings = null, positions = null;
        Map<Long,JSONArray> dictionaries = new HashMap<>();
        long previous = -1;
        try (Cursor rows = db.rawQuery("SELECT w.id,w.english,w.bank,m.meaning,w.spelling,m.pos FROM words w " +
                "JOIN word_meanings m ON m.word_id=w.id ORDER BY w.spelling,m.rowid", null)) {
            while (rows.moveToNext()) {
                long id = rows.getLong(0);
                if (id != previous) {
                    previous = id;
                    meanings = new JSONArray();
                    positions = new JSONArray();
                    JSONArray senses = new JSONArray();
                    dictionaries.put(id, senses);
                    entries.put(new JSONObject().put("senses", senses).put("id", id).put("word", rows.getString(1)).put("spelling", rows.getString(4))
                            .put("bank", rows.getString(2)).put("meanings", meanings).put("positions",positions));
                }
                meanings.put(rows.getString(3));
                positions.put(rows.getString(5));
            }
        }
        try (Cursor rows = db.rawQuery("SELECT word_id,pos,definition FROM word_senses ORDER BY word_id,pos,ordinal,rowid", null)) {
            long lastId = -1;
            String lastPos = "";
            JSONArray definitions = null;
            while (rows.moveToNext()) {
                long id = rows.getLong(0);
                JSONArray groups = dictionaries.get(id);
                if (groups == null) continue;
                String pos = rows.getString(1);
                if (id != lastId || !pos.equals(lastPos)) {
                    definitions = new JSONArray();
                    groups.put(new JSONObject().put("pos", pos).put("definitions", definitions));
                    lastId = id;
                    lastPos = pos;
                }
                definitions.put(rows.getString(2));
            }
        }
        return entries.toString();
    }

    @JavascriptInterface public boolean move(long id, String bank) {
        if (!bank.equals("new") && !bank.equals("forgot") && !bank.equals("fuzzy") && !bank.equals("known")) return false;
        ContentValues fields = new ContentValues();
        fields.put("bank", bank);
        return db.update("words", fields, "id=?", new String[]{String.valueOf(id)}) == 1;
    }

    @JavascriptInterface public boolean remove(long id) {
        String[] arg = {String.valueOf(id)};
        db.beginTransaction();
        try {
            db.delete("legacy_meanings", "word_id=?", arg);
            db.delete("word_senses", "word_id=?", arg);
            db.delete("word_meanings", "word_id=?", arg);
            boolean removed = db.delete("words", "id=?", arg) == 1;
            db.setTransactionSuccessful();
            return removed;
        } finally {
            db.endTransaction();
        }
    }
}
