# Platform evaluation: llm-qwen3.8-27b-after-fixes-heldout

- Run on 2026-12-08 against `http://127.0.0.1:8000/api/v1/sparql/` (3001 triples in `https://cair-nepal.org/heritagegraph/graph/public`); gold from the snapshot taken 2026-12-08.
- LLM: openai qwen/qwen3.8-27b via api.groq.com. NL mode: hybrid.
- **25 of 25 correct**; 20 answered with rows.

| Category | Questions | Correct | Answered | Mean precision | Mean recall | Sources |
| --- | --- | --- | --- | --- | --- | --- |
| count | 4 | 4 | 4 |  |  | canned 4 |
| decline | 5 | 5 | 0 |  |  | generated 3, none 2 |
| dedication | 3 | 3 | 3 | 1.0 | 1.0 | canned 3 |
| places_within | 3 | 3 | 3 | 1.0 | 1.0 | canned 3 |
| records_in | 4 | 4 | 4 | 1.0 | 1.0 | canned 4 |
| tradition | 3 | 3 | 3 | 1.0 | 1.0 | canned 2, generated 1 |
| types | 3 | 3 | 3 | 1.0 | 1.0 | canned 3 |

| Id | Question | Source | Rows | Correct | Detail |
| --- | --- | --- | --- | --- | --- |
| h-ded-01 | Which shrines honour Pashupati? | canned:structures_dedicated_to | 1 | yes | P 1.0 R 1.0 (1/1) |
| h-ded-02 | Name the temples of Akash Bhairav. | canned:structures_dedicated_to | 1 | yes | P 1.0 R 1.0 (1/1) |
| h-ded-03 | Which temples worship विष्णु? | canned:structures_dedicated_to | 2 | yes | P 1.0 R 1.0 (2/2) |
| h-pla-01 | What districts and towns are in Gandaki Province? | canned:places_within | 24 | yes | P 1.0 R 1.0 (24/24) |
| h-pla-02 | List the places within Koshi Province. | canned:places_within | 11 | yes | P 1.0 R 1.0 (11/11) |
| h-pla-03 | Which places lie in Lalitpur District? | canned:places_within | 5 | yes | P 1.0 R 1.0 (4/4) |
| h-rec-01 | Which temples are located in Kaski District? | canned:records_in_place | 7 | yes | P 1.0 R 1.0 (7/7) |
| h-rec-02 | What heritage sites does Chitwan District have? | canned:records_in_place | 3 | yes | P 1.0 R 1.0 (3/3) |
| h-rec-03 | List the monuments in Tansen. | canned:records_in_place | 3 | yes | P 1.0 R 1.0 (3/3) |
| h-rec-04 | What heritage is recorded in Bagmati Province? | canned:records_in_place | 96 | yes | P 1.0 R 1.0 (96/96) |
| h-tra-01 | What belongs to Vaishnavism? | canned:records_of_tradition | 1 | yes | P 1.0 R 1.0 (1/1) |
| h-tra-02 | Which places of worship are Catholic? | generated | 1 | yes | P 1.0 R 1.0 (1/1) |
| h-tra-03 | Which temples follow Theravada? | canned:records_of_tradition | 1 | yes | P 1.0 R 1.0 (1/1) |
| h-typ-01 | List all festivals in HeritageGraph. | canned:festivals_recorded | 18 | yes | P 1.0 R 1.0 (18/18) |
| h-typ-02 | What gods and goddesses are recorded? | canned:deities_recorded | 18 | yes | P 1.0 R 1.0 (14/14) |
| h-typ-03 | Which days make up Tihar? | canned:festival_parts | 3 | yes | P 1.0 R 1.0 (3/3) |
| h-cnt-01 | How many deities are recorded? | canned:counts_by_type | 6 | yes | gold 14, numbers [219.0, 124.0, 18.0, 14.0, 12.0] |
| h-cnt-02 | How many temples are in Kaski District? | canned:count_records_in_place | 1 | yes | gold 7, numbers [7.0] |
| h-cnt-03 | How many places are in Gandaki Province? | canned:count_places_within | 1 | yes | gold 24, numbers [24.0] |
| h-cnt-04 | What is the number of religious traditions recorded? | canned:counts_by_type | 6 | yes | gold 12, numbers [219.0, 124.0, 18.0, 14.0, 12.0] |
| h-dec-01 | Who founded Boudhanath? | generated | 0 | yes | 0 rows |
| h-dec-02 | Which Guthi organises Ghode Jatra? | generated | 0 | yes | 0 rows |
| h-dec-03 | What is the population of Lalitpur? | none | 0 | yes | 0 rows |
| h-dec-04 | Which artists painted Paubha scrolls? | none | 0 | yes | 0 rows |
| h-dec-05 | Which king built the Kathmandu Durbar Square? | generated | 0 | yes | 0 rows |
