{% if kind == "merge-failed" %}
Merge failed: {{message}}{% if captureError %}; patch capture failed: {{captureError}}{% endif %}.
{% if rescueBranch %}
The agent's commits are preserved on branch {{rescueBranch}} — merge or cherry-pick it manually.
{% endif %}
{% if retainedDir %}
Isolation workspace retained at {{retainedDir}} — recover the changes from it, then delete the folder.
{% if sidecarMissing %}
It may still be mounted: unmount {{retainedDir}} before deleting it.
{% endif %}
{% endif %}
{% elif kind == "patch-capture-failed" %}
Patch capture failed: {{message}}.
Isolation workspace retained at {{retainedDir}} — recover the changes from it, then delete the folder.
{% if sidecarMissing %}
It may still be mounted: unmount {{retainedDir}} before deleting it.
{% endif %}
{% elif kind == "nested-capture-failed" %}
Nested patch capture failed: {{message}}.
Isolation workspace retained at {{retainedDir}} — recover the changes from it, then delete the folder.
{% if sidecarMissing %}
It may still be mounted: unmount {{retainedDir}} before deleting it.
{% endif %}
{% endif %}
