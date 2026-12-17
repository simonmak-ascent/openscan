// Base rules shipped with the yara-x adapter. Generic, low-false-positive markers only.
// Authored in this repository (MIT, same licence as OpenScan); extend per engagement.

rule openscan_pem_private_key
{
    meta:
        description = "PEM-encoded private key"
    strings:
        $rsa = "-----BEGIN RSA PRIVATE KEY-----"
        $ec = "-----BEGIN EC PRIVATE KEY-----"
        $pkcs8 = "-----BEGIN PRIVATE KEY-----"
        $openssh = "-----BEGIN OPENSSH PRIVATE KEY-----"
    condition:
        any of them
}

rule openscan_aws_access_key_id
{
    meta:
        description = "AWS access key id shape"
    strings:
        $akia = /AKIA[0-9A-Z]{16}/
    condition:
        $akia
}

rule openscan_webshell_markers
{
    meta:
        description = "common PHP webshell primitives"
    strings:
        $a = "eval($_" nocase
        $b = "assert($_" nocase
        $c = "system($_" nocase
        $d = "passthru($_" nocase
    condition:
        2 of them
}
