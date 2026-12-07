import Foundation
import LocalAuthentication

struct CheckResult: Codable {
    let systemAuthAvailable: Bool
    let biometricsAvailable: Bool
    let biometryType: String
}

func biometryTypeName(_ type: LABiometryType) -> String {
    switch type {
    case .touchID:
        return "touchID"
    case .faceID:
        return "faceID"
    case .opticID:
        return "opticID"
    default:
        return "none"
    }
}

func runCheck() {
    let sysCtx = LAContext()
    var sysErr: NSError?
    let systemOk = sysCtx.canEvaluatePolicy(.deviceOwnerAuthentication, error: &sysErr)

    let bioCtx = LAContext()
    var bioErr: NSError?
    let bioOk = bioCtx.canEvaluatePolicy(.deviceOwnerAuthenticationWithBiometrics, error: &bioErr)

    let result = CheckResult(
        systemAuthAvailable: systemOk,
        biometricsAvailable: bioOk,
        biometryType: biometryTypeName(bioCtx.biometryType)
    )

    let encoder = JSONEncoder()
    if let data = try? encoder.encode(result), let json = String(data: data, encoding: .utf8) {
        print(json)
        exit(0)
    }
    fputs("Failed to encode check result\n", stderr)
    exit(1)
}

func runAuth(reason: String) {
    let context = LAContext()
    var error: NSError?
    guard context.canEvaluatePolicy(.deviceOwnerAuthentication, error: &error) else {
        let message = error?.localizedDescription ?? "系统身份验证当前不可用"
        fputs("UNAVAILABLE: \(message)\n", stderr)
        exit(2)
    }

    let semaphore = DispatchSemaphore(value: 0)
    var authSuccess = false
    var authError: Error?

    context.evaluatePolicy(.deviceOwnerAuthentication, localizedReason: reason) { success, err in
        authSuccess = success
        authError = err
        semaphore.signal()
    }

    semaphore.wait()

    if authSuccess {
        print("OK")
        exit(0)
    }

    if let laErr = authError as? LAError {
        switch laErr.code {
        case .userCancel, .appCancel, .systemCancel:
            fputs("CANCELLED: 系统身份验证已取消\n", stderr)
            exit(3)
        default:
            fputs("FAILED: \(laErr.localizedDescription)\n", stderr)
            exit(1)
        }
    }

    let msg = authError?.localizedDescription ?? "系统身份验证未通过"
    fputs("FAILED: \(msg)\n", stderr)
    exit(1)
}

let args = CommandLine.arguments
if args.count >= 2 && args[1] == "check" {
    runCheck()
} else if args.count >= 2 && args[1] == "auth" {
    let reason = args.count >= 3 && !args[2].trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
        ? args[2]
        : "验证系统身份以继续操作 AirNote"
    runAuth(reason: reason)
} else {
    fputs("Usage: airnote-macos-auth <check|auth [reason]>\n", stderr)
    exit(64)
}
