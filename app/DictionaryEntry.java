package online.zgcc.yandu;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

final class DictionaryEntry {
    final String lemma;
    final JSONArray senses;
    final String contextPos, contextMeaning;

    DictionaryEntry(String json) throws JSONException {
        JSONObject entry = new JSONObject(json);
        contextPos = entry.optString("contextPos","").trim();
        contextMeaning = entry.optString("contextMeaning","").trim();
        if (!(entry.opt("lemma") instanceof String)) throw new JSONException("Missing headword");
        lemma = entry.getString("lemma").trim();
        if (lemma.length() > 120 || !lemma.matches("(?=.*[A-Za-zÀ-ÖØ-öø-ÿ])[A-Za-zÀ-ÖØ-öø-ÿ0-9]+(?:['’‐‑-][A-Za-zÀ-ÖØ-öø-ÿ0-9]+)*"))
            throw new JSONException("Invalid headword");
        senses = entry.getJSONArray("senses");
        if (senses.length() == 0 || senses.length() > 24) throw new JSONException("Invalid senses");
        for (int i = 0; i < senses.length(); i++) {
            JSONObject group = senses.getJSONObject(i);
            if (!(group.opt("pos") instanceof String)) throw new JSONException("Missing part of speech");
            String pos = group.getString("pos").trim();
            JSONArray definitions = group.getJSONArray("definitions");
            if (pos.isEmpty() || pos.length() > 20 || definitions.length() == 0 || definitions.length() > 100)
                throw new JSONException("Invalid part of speech");
            for (int j = 0; j < definitions.length(); j++) {
                Object value = definitions.get(j);
                if (!(value instanceof String) || ((String)value).trim().isEmpty() || ((String)value).length() > 500)
                    throw new JSONException("Invalid definition");
            }
        }
    }

    void requireRanked() throws JSONException {
        String allowed = "(n|v|adj|adv|pron|prep|conj|det|art|aux|mod|num|int|part|abbr|pref|suff)\\.";
        if (!contextPos.matches(allowed) || contextMeaning.isEmpty() || contextMeaning.length() > 500)
            throw new JSONException("Missing contextual gloss");
        java.util.Set<String> found = new java.util.HashSet<>();
        for (int i=0; i<senses.length(); i++) {
            String pos = senses.getJSONObject(i).getString("pos").trim();
            if (!pos.matches(allowed) || !found.add(pos)) throw new JSONException("Invalid dictionary group");
        }
    }
}
