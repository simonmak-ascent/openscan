package main

# Minimal, operator-owned Kubernetes policy: a container must declare resource limits and must
# not run privileged. Extend this file rather than editing the adapter. OPA 1.x Rego syntax.
# Pods carry containers at spec.containers; workload kinds nest them under
# spec.template.spec.containers.
containers contains c if {
  input.kind == "Pod"
  c := input.spec.containers[_]
}

containers contains c if {
  c := input.spec.template.spec.containers[_]
}

containers contains c if {
  c := input.spec.jobTemplate.spec.template.spec.containers[_]
}

deny contains msg if {
  container := containers[_]
  not container.resources.limits
  msg := sprintf("container %q has no resource limits", [container.name])
}

deny contains msg if {
  container := containers[_]
  container.securityContext.privileged == true
  msg := sprintf("container %q runs privileged", [container.name])
}
