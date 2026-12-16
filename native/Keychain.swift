import Foundation
import Security

/// The native host handles credential requests from its child only.
/// Neither the saved secret nor a credential response goes back to the web view.
final class Keychain {
    #if SMOKE
    private var memory = [String:String]()
    #else
    private let service = "app.sastakode.desktop.provider"
    #endif

    func reply(to message: [String:Any]) -> [String:Any] {
        var result: [String:Any] = [
            "type": "credentialResult",
            "request": message["request"] as? String ?? ""
        ]
        guard let base = message["base"] as? String, !base.isEmpty,
              let action = message["action"] as? String else {
            result["error"] = "Missing credential details."
            return result
        }
        let key = message["key"] as? String
        guard ["get", "has", "save", "delete"].contains(action), action != "save" || key?.isEmpty == false else {
            result["error"] = "Invalid credential action."
            return result
        }
        #if SMOKE
        switch action {
        case "has": result["key"] = memory[base] != nil
        case "save": memory[base] = key
        case "delete": memory[base] = nil
        default: result["key"] = memory[base]
        }
        #else
        let account: [String:Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: service,
            kSecAttrAccount as String: base
        ]
        var status: OSStatus
        switch action {
        case "has":
            var query = account
            query[kSecReturnAttributes as String] = true
            query[kSecMatchLimit as String] = kSecMatchLimitOne
            var metadata: CFTypeRef?
            status = SecItemCopyMatching(query as CFDictionary, &metadata)
            result["key"] = status == errSecSuccess
        case "save":
            let value: [String:Any] = [kSecValueData as String: Data(key!.utf8)]
            status = SecItemUpdate(account as CFDictionary, value as CFDictionary)
            if status == errSecItemNotFound {
                var item = account.merging(value) { _, new in new }
                item[kSecAttrLabel as String] = "Sastakode · " + base
                status = SecItemAdd(item as CFDictionary, nil)
            }
        case "delete":
            status = SecItemDelete(account as CFDictionary)
        default:
            var query = account
            query[kSecReturnData as String] = true
            query[kSecMatchLimit as String] = kSecMatchLimitOne
            var item: CFTypeRef?
            status = SecItemCopyMatching(query as CFDictionary, &item)
            if status == errSecSuccess, let bytes = item as? Data {
                result["key"] = String(data: bytes, encoding: .utf8)
            }
        }
        if status != errSecSuccess && !(status == errSecItemNotFound && action != "save") {
            let reason = SecCopyErrorMessageString(status, nil) as String? ?? "OSStatus \(status)"
            result["error"] = "Keychain: " + reason
        }
        #endif
        return result
    }
}
