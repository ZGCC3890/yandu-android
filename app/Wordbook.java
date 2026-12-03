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

public final class Wordbook {
    private final SQLiteDatabase db;

    public Wordbook(SQLiteDatabase db) {
        this.db = db;
        db.execSQL("CREATE TABLE IF NOT EXISTS words (" +
                "id INTEGER PRIMARY KEY AUTOINCREMENT, spelling TEXT NOT NULL UNIQUE, " +
                "english TEXT NOT NULL, bank TEXT NOT NULL DEFAULT 'new')");
        db.execSQL("CREATE TABLE IF NOT EXISTS word_meanings (" +
                "word_id INTEGER NOT NULL, meaning TEXT NOT NULL, UNIQUE(word_id, meaning))");
    }

    private String spelling(String word) {
        return Normalizer.normalize(word.trim(), Normalizer.Form.NFKC).toLowerCase(Locale.ROOT)
                .replace('’', '\'').replace('‐', '-').replace('‑', '-');
    }

    @JavascriptInterface public boolean contains(String word, String meaning) {
        try (Cursor rows = db.rawQuery("SELECT 1 FROM words w JOIN word_meanings m ON m.word_id=w.id " +
                "WHERE w.spelling=? AND m.meaning=?", new String[]{spelling(word), meaning.trim()})) {
            return rows.moveToFirst();
        }
    }

    @JavascriptInterface public boolean add(String word, String meaning) {
        String key = spelling(word);
        if (key.isEmpty() || meaning.trim().isEmpty()) return false;
        db.beginTransaction();
        try {
            db.execSQL("INSERT OR IGNORE INTO words(spelling,english) VALUES (?,?)",
                    new Object[]{key, word.trim()});
            db.execSQL("INSERT OR IGNORE INTO word_meanings(word_id,meaning) SELECT id,? FROM words WHERE spelling=?",
                    new Object[]{meaning.trim(), key});
            db.setTransactionSuccessful();
            return true;
        } finally {
            db.endTransaction();
        }
    }

    @JavascriptInterface public String list() throws JSONException {
        JSONArray entries = new JSONArray();
        JSONArray meanings = null;
        long previous = -1;
        try (Cursor rows = db.rawQuery("SELECT w.id,w.english,w.bank,m.meaning,w.spelling FROM words w " +
                "JOIN word_meanings m ON m.word_id=w.id ORDER BY w.spelling,m.rowid", null)) {
            while (rows.moveToNext()) {
                long id = rows.getLong(0);
                if (id != previous) {
                    previous = id;
                    meanings = new JSONArray();
                    entries.put(new JSONObject().put("id", id).put("word", rows.getString(1)).put("spelling", rows.getString(4))
                            .put("bank", rows.getString(2)).put("meanings", meanings));
                }
                meanings.put(rows.getString(3));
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
            db.delete("word_meanings", "word_id=?", arg);
            boolean removed = db.delete("words", "id=?", arg) == 1;
            db.setTransactionSuccessful();
            return removed;
        } finally {
            db.endTransaction();
        }
    }
}
