# Spécification de sécurité Firestore — LA PAUSE (Nouvel An 2027)

## Invariants de données
1. Un visiteur public peut **uniquement créer** une demande dans `/reservations/{reservationId}`. Toute opération `get`, `list`, `update`, ou `delete` est refusée.
2. Une demande créée publiquement doit impérativement avoir `status == "pending"`, `internalNote == ""`, `totalGuests == adults + children`, et `createdAt == updatedAt == request.time`.
3. L'accès au back-office (`read`, `list`, `update`, `delete` sur `reservations`, et `write` sur `eventSettings`/`admins`) exige un utilisateur connecté avec `email_verified == true` et soit l'e-mail propriétaire vérifié (`mhzonesante@gmail.com`), soit un document existant dans `/admins/{uid}`.
4. Les champs `createdAt` et `reference` d'une réservation sont immuables après création.
5. Aucun champ inconnu (« shadow field ») n'est accepté.

## Les 12 charges utiles adverses (« Dirty Dozen »)
1. **Lecture publique directe (`get /reservations/res_1`)** → Refusée (`PERMISSION_DENIED`).
2. **Énumération publique (`list /reservations`)** → Refusée (`PERMISSION_DENIED`).
3. **Auto-confirmation à la création (`status: "confirmed"`)** → Refusée.
4. **Injection de note interne (`internalNote: "VIP gratuit"`)** → Refusée.
5. **Incohérence de total (`adults: 2, children: 1, totalGuests: 1`)** → Refusée.
6. **Champ parasite (`isAdmin: true`)** → Refusée via `hasOnly`.
7. **Horodatage falsifié (`createdAt` différent de `request.time`)** → Refusée.
8. **ID de document malveillant (`../admin` ou > 128 caractères)** → Refusée via `isValidId`.
9. **E-mail admin non vérifié (`email_verified: false`)** → Refusée.
10. **Adultes négatifs ou nuls (`adults: 0`)** → Refusée.
11. **Modification du `createdAt` ou `reference` par un admin** → Refusée (immutabilité).
12. **Écriture publique sur `/eventSettings/nye2027`** → Refusée.
