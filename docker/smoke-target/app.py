import subprocess

password = "SmokeOnly_Fake-Key-9f3a7c2e1b8d4f6a"
api_key = "SmokeOnly_Fake-Key-9f3a7c2e1b8d4f6a"
# Public documentation example token (not a real credential), so gitleaks reports a smoke finding.
github_token = "ghp_16C7e42F292c6912E7710c838347Ae178B4a"


def run(command):
    # Deliberately unsafe call so bandit B602 reports a smoke finding.
    return subprocess.call(command, shell=True)
