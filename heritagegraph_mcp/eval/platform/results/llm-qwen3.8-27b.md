# Platform evaluation: llm-qwen3.8-27b

- Run on 2026-12-08 against `http://127.0.0.1:8000/api/v1/sparql/` (3001 triples in `https://cair-nepal.org/heritagegraph/graph/public`); gold from the snapshot taken 2026-12-08.
- LLM: openai qwen/qwen3.8-27b via api.groq.com. NL mode: hybrid.
- **35 of 40 correct**; 32 answered with rows. The LLM failed on 3 question(s), which fell back to no LLM.

| Category | Questions | Correct | Answered | Mean precision | Mean recall | Sources |
| --- | --- | --- | --- | --- | --- | --- |
| count | 5 | 5 | 5 |  |  | canned 5 |
| decline | 6 | 5 | 1 |  |  | generated 4, none 2 |
| dedication | 9 | 5 | 6 | 0.556 | 0.556 | canned 7, generated 1, none 1 |
| places_within | 5 | 5 | 5 | 1.0 | 1.0 | canned 5 |
| records_in | 7 | 7 | 7 | 1.0 | 1.0 | canned 7 |
| tradition | 4 | 4 | 4 | 1.0 | 1.0 | canned 4 |
| types | 4 | 4 | 4 | 1.0 | 1.0 | canned 4 |

| Id | Question | Source | Rows | Correct | Detail |
| --- | --- | --- | --- | --- | --- |
| ded-01 | Which temples are dedicated to Bhadrakali? | canned:structures_dedicated_to | 3 | yes | P 1.0 R 1.0 (3/3) |
| ded-02 | Which temples are dedicated to Akash Bhairav? | canned:structures_dedicated_to | 1 | yes | P 1.0 R 1.0 (1/1) |
| ded-03 | Which temple is dedicated to Pashupati? | canned:structures_dedicated_to | 1 | yes | P 1.0 R 1.0 (1/1) |
| ded-04 | Which temples are dedicated to Shiva? | generated | 0 | no | P 0.0 R 0.0 (0/5) |
| ded-05 | Which temples are dedicated to Vishnu? | canned:structures_dedicated_to | 0 | no | P 0.0 R 0.0 (0/2) |
| ded-06 | Which temples are dedicated to Kali? | canned:structures_dedicated_to | 3 | no | P 0.0 R 0.0 (3/1) |
| ded-07 | Which temples are dedicated to शिव? | canned:structures_dedicated_to | 5 | yes | P 1.0 R 1.0 (5/5) |
| ded-08 | Where is Bhadrakali worshipped? | canned:structures_dedicated_to | 3 | yes | P 1.0 R 1.0 (3/3) |
| ded-09 | List the shrines of Chamunda. | none | 0 | no | P 0.0 R 0.0 (0/1) |
| pla-01 | Which places are inside Kathmandu District? | canned:places_within | 17 | yes | P 1.0 R 1.0 (15/15) |
| pla-02 | Which places are in Syangja District? | canned:places_within | 8 | yes | P 1.0 R 1.0 (8/8) |
| pla-03 | What places are part of Lumbini Province? | canned:places_within | 21 | yes | P 1.0 R 1.0 (21/21) |
| pla-04 | Which towns are in the Kathmandu Valley? | canned:places_within | 6 | yes | P 1.0 R 1.0 (3/3) |
| pla-05 | Which places are in Saptari District? | canned:places_within | 4 | yes | P 1.0 R 1.0 (4/4) |
| rec-01 | What heritage is recorded in Kathmandu? | canned:records_in_place | 46 | yes | P 1.0 R 1.0 (46/46) |
| rec-02 | Which temples are in Lalitpur? | canned:records_in_place | 5 | yes | P 1.0 R 1.0 (5/5) |
| rec-03 | What temples are in Palpa District? | canned:records_in_place | 9 | yes | P 1.0 R 1.0 (9/9) |
| rec-04 | Which temples are in Bhaktapur? | canned:records_in_place | 3 | yes | P 1.0 R 1.0 (3/3) |
| rec-05 | What heritage sites are in Mustang District? | canned:records_in_place | 5 | yes | P 1.0 R 1.0 (5/5) |
| rec-06 | Show me the temples in the Kathmandu Valley. | canned:records_in_place | 9 | yes | P 1.0 R 1.0 (9/9) |
| rec-07 | What is recorded in Saptari District? | canned:records_in_place | 9 | yes | P 1.0 R 1.0 (9/9) |
| tra-01 | Which temples and deities belong to Hinduism? | canned:records_of_tradition | 18 | yes | P 1.0 R 1.0 (15/15) |
| tra-02 | Which places of worship belong to Islam? | canned:records_of_tradition | 2 | yes | P 1.0 R 1.0 (2/2) |
| tra-03 | Which deities belong to Buddhism? | canned:deities_of_tradition | 2 | yes | P 1.0 R 1.0 (2/2) |
| tra-04 | What is associated with Jainism? | canned:records_of_tradition | 2 | yes | P 1.0 R 1.0 (1/1) |
| typ-01 | Which festivals are recorded? | canned:festivals_recorded | 18 | yes | P 1.0 R 1.0 (18/18) |
| typ-02 | Which deities does HeritageGraph know about? | canned:deities_recorded | 18 | yes | P 1.0 R 1.0 (14/14) |
| typ-03 | Which religious traditions are recorded? | canned:traditions_recorded | 12 | yes | P 1.0 R 1.0 (12/12) |
| typ-04 | Which festivals are part of Tihar? | canned:festival_parts | 3 | yes | P 1.0 R 1.0 (3/3) |
| cnt-01 | How many festivals are recorded? | canned:counts_by_type | 6 | yes | gold 18, numbers [219.0, 124.0, 18.0, 14.0, 12.0] |
| cnt-02 | How many temples are dedicated to Bhadrakali? | canned:deities_with_temples | 8 | yes | gold 3, numbers [5.0, 3.0, 2.0, 1.0, 1.0] |
| cnt-03 | How many places are inside Kathmandu District? | canned:count_places_within | 1 | yes | gold 15, numbers [15.0] |
| cnt-04 | How many temples are in Kathmandu? | canned:count_records_in_place | 1 | yes | gold 46, numbers [46.0] |
| cnt-05 | How many temples are dedicated to Shiva? | canned:deities_with_temples | 8 | yes | gold 5, numbers [5.0, 3.0, 2.0, 1.0, 1.0] |
| dec-01 | Who commissioned the Pashupatinath Temple? | generated | 0 | yes | 0 rows |
| dec-02 | Which Guthi maintains the Changu Narayan Temple? | none | 0 | yes | 0 rows |
| dec-03 | What is the height of Dharahara? | none | 0 | yes | 0 rows |
| dec-04 | Which temples did Araniko design? | generated | 100 | no | 100 rows |
| dec-05 | Which rituals are performed during Dashain? | generated | 0 | yes | 0 rows |
| dec-06 | Who is the current Kumari? | generated | 0 | yes | 0 rows |
