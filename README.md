# 🚨 Decentralized Emergency Power Allocation System

Welcome to a revolutionary Web3 solution for managing emergency power during disasters! This project uses the Stacks blockchain and Clarity smart contracts to create a transparent, decentralized system that prioritizes critical infrastructure like hospitals and emergency services while fairly allocating limited power resources from community providers.

## ✨ Features
🔒 Register users and power providers with verified priorities  
⚡ Submit and prioritize power allocation requests during emergencies  
📊 Immutable logging of allocations for transparency and audits  
🏆 Token-based incentives for power providers (e.g., rewards for sharing excess energy)  
🚨 Emergency mode activation to enforce priority rules  
🔄 Dynamic reallocation if conditions change (e.g., new disasters or restored grids)  
✅ Oracle integration for real-time disaster verification  
💰 Fair bidding for non-critical users to access surplus power  

## 🛠 How It Works
This system involves 8 smart contracts written in Clarity, ensuring secure and automated operations on the Stacks blockchain. It solves real-world problems like power shortages in hurricanes, earthquakes, or blackouts by decentralizing decision-making away from centralized utilities, reducing corruption and delays.

### Smart Contracts Overview
1. **UserRegistry.clar**: Handles registration of users (e.g., hospitals, homes) with priority levels (critical, high, medium, low). Uses proofs for verification.  
2. **ProviderRegistry.clar**: Allows power providers (e.g., solar farms, battery owners) to register available resources and capacities.  
3. **EmergencyDeclaration.clar**: Triggers emergency mode based on oracle data or governance votes, locking the system into priority-based allocation.  
4. **RequestSubmission.clar**: Users submit power requests with details like location, amount needed, and duration.  
5. **PriorityOracle.clar**: Integrates external oracles to fetch real-time data on disaster status and validate user priorities.  
6. **AllocationEngine.clar**: Core logic for prioritizing and assigning power based on rules (e.g., critical needs first, then FIFO for others).  
7. **PowerToken.clar**: Manages fungible tokens representing power units; providers mint tokens, users burn/redeem them for allocation.  
8. **AuditLog.clar**: Records all transactions immutably for post-disaster reviews and disputes.

**For Users (e.g., Hospitals or Households)**  
- Register your entity and priority via UserRegistry (provide proof like NFT for critical status).  
- During a disaster, call RequestSubmission with your needs (e.g., 10kW for 24 hours).  
- The AllocationEngine automatically prioritizes and assigns power if available—critical users get first dibs!  

**For Power Providers (e.g., Community Generators)**  
- Register your resources in ProviderRegistry (e.g., 50kW available).  
- Mint PowerTokens proportional to your contribution.  
- Earn rewards (e.g., governance tokens) when your power is allocated, incentivizing sharing.  

**For Verifiers/Auditors**  
- Use AuditLog to query any allocation history.  
- Call PriorityOracle to confirm disaster status or user verifications.  

Activate emergency mode via EmergencyDeclaration, and watch the system handle allocations transparently. No single point of failure—pure decentralization in action!