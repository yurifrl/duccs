{{- define "duccs.name" -}}
{{- if eq .Release.Name .Chart.Name -}}
{{ .Chart.Name }}
{{- else -}}
{{ printf "%s-%s" .Chart.Name (.Release.Name | replace "." "-") }}
{{- end -}}
{{- end -}}

{{- define "duccs.selector" -}}
app.kubernetes.io/name: {{ .Chart.Name }}
app.kubernetes.io/instance: {{ .Release.Name | quote }}
{{- end -}}

{{- define "duccs.labels" -}}
{{ include "duccs.selector" . }}
app.kubernetes.io/managed-by: {{ .Release.Service | quote }}
helm.sh/chart: {{ printf "%s-%s" .Chart.Name .Chart.Version | replace "+" "_" | quote }}
{{- end -}}

{{- define "duccs.port" -}}3000{{- end -}}

{{- define "duccs.version" -}}
{{- $digest := .Values.image.digest | trimPrefix "sha256:" | trunc 12 -}}
{{- default $digest .Values.image.tag | trunc 63 | trimAll "._-" | default "custom" -}}
{{- end -}}

{{- define "duccs.image" -}}
{{- if .Values.image.digest -}}
{{- if .Values.image.tag }}{{ fail "Set only one of image.tag or image.digest" }}{{ end -}}
{{ printf "%s@%s" .Values.image.repository .Values.image.digest }}
{{- else -}}
{{ printf "%s:%s" .Values.image.repository (required "Set image.tag or image.digest" .Values.image.tag) }}
{{- end -}}
{{- end -}}

{{- define "duccs.origin" -}}
{{- $origin := required "Set origin to the external HTTPS origin" .Values.origin -}}
{{- $parts := splitList ":" (trimPrefix "https://" $origin) -}}
{{- if and (gt (len $parts) 1) (gt (int (last $parts)) 65535) -}}
{{ fail "The origin port must be between 1 and 65535" }}
{{- end -}}
{{ $origin }}
{{- end -}}
