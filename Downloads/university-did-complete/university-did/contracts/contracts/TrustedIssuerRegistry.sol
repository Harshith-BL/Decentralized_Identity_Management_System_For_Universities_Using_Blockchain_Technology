// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @title TrustedIssuerRegistry
/// @author University DID System
/// @notice A whitelist of issuers (universities) that verifiers may trust.
/// @dev Only the owner (the university) can change the list. Issuers are keyed by the
///      Ethereum address behind their did:ethr identity. No personal data is stored here.
contract TrustedIssuerRegistry {
    /// @notice Information stored for each registered issuer.
    struct Issuer {
        string did;          // e.g. "did:ethr:0x..." (human readable, for verifiers/UI)
        string name;         // e.g. "Example University"
        bool active;         // false once deactivated
        uint64 registeredAt; // unix time of first registration
        uint64 updatedAt;    // unix time of last state change
    }

    /// @notice Contract owner (the university admin account).
    address public owner;

    mapping(address => Issuer) private _issuers;
    mapping(address => bool) private _exists;
    address[] private _issuerList;

    /// @notice Emitted when a new issuer is registered.
    event IssuerRegistered(address indexed issuer, string did, string name);
    /// @notice Emitted when an issuer is deactivated.
    event IssuerDeactivated(address indexed issuer);
    /// @notice Emitted when a deactivated issuer is reactivated.
    event IssuerReactivated(address indexed issuer);
    /// @notice Emitted when ownership moves to a new account.
    event OwnershipTransferred(address indexed previousOwner, address indexed newOwner);

    error NotOwner();
    error ZeroAddress();
    error AlreadyRegistered();
    error UnknownIssuer();
    error AlreadyInState();

    modifier onlyOwner() {
        if (msg.sender != owner) revert NotOwner();
        _;
    }

    /// @notice Sets the deployer as the owner.
    constructor() {
        owner = msg.sender;
        emit OwnershipTransferred(address(0), msg.sender);
    }

    /// @notice Register a new trusted issuer.
    /// @param issuer Ethereum address that controls the issuer DID.
    /// @param did The issuer DID string (informational).
    /// @param name Display name of the issuer.
    function registerIssuer(address issuer, string calldata did, string calldata name) external onlyOwner {
        if (issuer == address(0)) revert ZeroAddress();
        if (_exists[issuer]) revert AlreadyRegistered();
        _exists[issuer] = true;
        _issuerList.push(issuer);
        _issuers[issuer] = Issuer({
            did: did,
            name: name,
            active: true,
            registeredAt: uint64(block.timestamp),
            updatedAt: uint64(block.timestamp)
        });
        emit IssuerRegistered(issuer, did, name);
    }

    /// @notice Stop trusting an issuer (e.g. its key was compromised).
    /// @param issuer Address of the issuer to deactivate.
    function deactivateIssuer(address issuer) external onlyOwner {
        if (!_exists[issuer]) revert UnknownIssuer();
        Issuer storage i = _issuers[issuer];
        if (!i.active) revert AlreadyInState();
        i.active = false;
        i.updatedAt = uint64(block.timestamp);
        emit IssuerDeactivated(issuer);
    }

    /// @notice Trust a previously deactivated issuer again.
    /// @param issuer Address of the issuer to reactivate.
    function reactivateIssuer(address issuer) external onlyOwner {
        if (!_exists[issuer]) revert UnknownIssuer();
        Issuer storage i = _issuers[issuer];
        if (i.active) revert AlreadyInState();
        i.active = true;
        i.updatedAt = uint64(block.timestamp);
        emit IssuerReactivated(issuer);
    }

    /// @notice Hand over ownership to a new account.
    /// @param newOwner The new owner address.
    function transferOwnership(address newOwner) external onlyOwner {
        if (newOwner == address(0)) revert ZeroAddress();
        emit OwnershipTransferred(owner, newOwner);
        owner = newOwner;
    }

    /// @notice Verifier check: is this issuer registered AND currently active?
    /// @param issuer Address behind the issuer DID.
    /// @return True if the issuer is trusted right now.
    function isTrusted(address issuer) external view returns (bool) {
        return _exists[issuer] && _issuers[issuer].active;
    }

    /// @notice Read the stored details of an issuer.
    /// @param issuer Address behind the issuer DID.
    /// @return The Issuer struct (reverts if unknown).
    function getIssuer(address issuer) external view returns (Issuer memory) {
        if (!_exists[issuer]) revert UnknownIssuer();
        return _issuers[issuer];
    }

    /// @notice Number of issuers ever registered.
    function issuerCount() external view returns (uint256) {
        return _issuerList.length;
    }

    /// @notice Address of the issuer at a given index (for listing in the UI).
    /// @param index Position in the registration order.
    function issuerAt(uint256 index) external view returns (address) {
        return _issuerList[index];
    }
}
