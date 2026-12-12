/* ============================================================
   Настройки Supabase для сетевой игры.

   url     — Project URL (без /rest/v1/).
   anonKey — публичный anon/public/publishable key.

   ВАЖНО: сюда кладётся только публичный ключ.
   secret/service_role key в браузерном коде хранить нельзя.

   Если поля пустые, онлайн-режим работает в локальном варианте
   через BroadcastChannel — только между вкладками одного браузера.
   ============================================================ */

window.MATH_BATTLE_SUPABASE = {
  url: "https://qoqbxemxeyrymhuzhuta.supabase.co",
  anonKey: "sb_publishable_toTdIkgtDtSyrqOiHELpTA_9vAFqA6T",
};
