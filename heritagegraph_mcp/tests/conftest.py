import os
import tempfile

# Isolate state + deterministic settings before the package reads the environment.
os.environ.setdefault("HG_LEARNED_STORE", os.path.join(tempfile.mkdtemp(), "learned.jsonl"))
os.environ.setdefault("HG_LLM_PROVIDER", "none")
