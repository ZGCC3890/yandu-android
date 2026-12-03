package online.zgcc.yandu;

import android.content.ContentValues;
import android.database.Cursor;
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
            long id;
            try (Cursor row = db.rawQuery("SELECT id FROM words WHERE spelling=?", new String[]{key})) {
                if (!row.moveToFirst()) return false;
                id = row.getLong(0);
            }
            db.execSQL("INSERT OR IGNORE INTO word_meanings(word_id,meaning) VALUES (?,?)", new Object[]{id, meaning.trim()});
            for (int i = 0; i < entry.senses.length(); i++) {
                JSONObject group = entry.senses.getJSONObject(i);
                String pos = group.getString("pos").trim();
                JSONArray definitions = group.getJSONArray("definitions");
                for (int j = 0; j < definitions.length(); j++) {
                    db.execSQL("INSERT OR IGNORE INTO word_senses(word_id,pos,definition) VALUES (?,?,?)",
                            new Object[]{id, pos, definitions.getString(j).trim()});
                }
            }
            db.setTransactionSuccessful();
            return true;
        } finally {
            db.endTransaction();
        }
    }

    @JavascriptInterface public String list() throws JSONException {
        JSONArray entries = new JSONArray();
        JSONArray meanings = null;
        Map<Long,JSONArray> dictionaries = new HashMap<>();
        long previous = -1;
        try (Cursor rows = db.rawQuery("SELECT w.id,w.english,w.bank,m.meaning,w.spelling FROM words w " +
                "JOIN word_meanings m ON m.word_id=w.id ORDER BY w.spelling,m.rowid", null)) {
            while (rows.moveToNext()) {
                long id = rows.getLong(0);
                if (id != previous) {
                    previous = id;
                    meanings = new JSONArray();
                    JSONArray senses = new JSONArray();
                    dictionaries.put(id, senses);
                    entries.put(new JSONObject().put("senses", senses).put("id", id).put("word", rows.getString(1)).put("spelling", rows.getString(4))
                            .put("bank", rows.getString(2)).put("meanings", meanings));
                }
                meanings.put(rows.getString(3));
            }
        }
        try (Cursor rows = db.rawQuery("SELECT word_id,pos,definition FROM word_senses ORDER BY word_id,pos,rowid", null)) {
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
