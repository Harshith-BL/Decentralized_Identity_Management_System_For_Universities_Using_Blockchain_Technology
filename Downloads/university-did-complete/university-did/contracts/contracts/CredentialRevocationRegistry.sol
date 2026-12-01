// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @notice Minimal interface of TrustedIssuerRegistry used by this contract.
interface ITrustedIssuerRegistry {
    function isTrusted(address issuer) external view returns (bool);
}

/// @title CredentialRevocationRegistry
/// @author University DID System
/// @notice Stores ONLY a credential hash, the issuer address, and revocation status.
///         No student data ever touches the chain.
/// @dev Flow: the issuer anchors a hash at issuance time (so it is bound to that issuer),
///      and later only that same issuer can revoke it. This stops strangers from
///      "pre-revoking" hashes that belong to someone else.
contract CredentialRevocationRegistry {
    /// @notice On-chain record of one credential.
    struct Record {
        address issuer;     // who anchored (and may revoke) it
        uint64 issuedAt;    // anchor time
        uint64 revokedAt;   // 0 while valid
        bool revoked;
    }

    /// @notice Registry used to check that anchoring issuers are trusted.
    ITrustedIssuerRegistry public immutable issuerRegistry;

    mapping(bytes32 => Record) private _records;

    /// @notice Emitted when an issuer anchors a new credential hash.
    event CredentialAnchored(bytes32 indexed credentialHash, address indexed issuer);
    /// @notice Emitted when the issuer revokes a credential.
    event CredentialRevoked(bytes32 indexed credentialHash, address indexed issuer, uint64 revokedAt);

    error ZeroHash();
    error IssuerNotTrusted();
    error AlreadyAnchored();
    error UnknownCredential();
    error NotCredentialIssuer();
    error AlreadyRevoked();

    /// @param registry Address of the deployed TrustedIssuerRegistry.
    constructor(address registry) {
        issuerRegistry = ITrustedIssuerRegistry(registry);
    }

    /// @notice Anchor a credential hash at issuance. Caller must be a trusted issuer.
    /// @param credentialHash keccak256 hash of the issued credential (JWT string).
    function anchorCredential(bytes32 credentialHash) external {
        if (credentialHash == bytes32(0)) revert ZeroHash();
        if (!issuerRegistry.isTrusted(msg.sender)) revert IssuerNotTrusted();
        if (_records[credentialHash].issuer != address(0)) revert AlreadyAnchored();
        _records[credentialHash] = Record({
            issuer: msg.sender,
            issuedAt: uint64(block.timestamp),
            revokedAt: 0,
            revoked: false
        });
        emit CredentialAnchored(credentialHash, msg.sender);
    }

    /// @notice Revoke a credential. Only the issuer that anchored it may call this.
    /// @param credentialHash The hash that was anchored earlier.
    function revokeCredential(bytes32 credentialHash) external {
        Record storage r = _records[credentialHash];
        if (r.issuer == address(0)) revert UnknownCredential();
        if (r.issuer != msg.sender) revert NotCredentialIssuer();
        if (r.revoked) revert AlreadyRevoked();
        r.revoked = true;
        r.revokedAt = uint64(block.timestamp);
        emit CredentialRevoked(credentialHash, msg.sender, r.revokedAt);
    }

    /// @notice Verifier check: has this credential been revoked?
    /// @param credentialHash Hash of the credential being verified.
    /// @return True if revoked.
    function isRevoked(bytes32 credentialHash) external view returns (bool) {
        return _records[credentialHash].revoked;
    }

    /// @notice Full on-chain record (issuer, times, status).
    /// @param credentialHash Hash of the credential.
    /// @return The Record struct (zeroed if never anchored).
    function getRecord(bytes32 credentialHash) external view returns (Record memory) {
        return _records[credentialHash];
    }
}
