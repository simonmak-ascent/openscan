# conftest policy

Rego policies evaluated by the `conftest` adapter against a path target. `kubernetes.rego` is a
minimal example (resource limits, privileged containers); extend it with your own rules. The
package must stay `main` so `conftest test -p <this dir>` finds `deny`/`warn` rules.
